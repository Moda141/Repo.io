"""Large uploads (openspec/changes/large-uploads)."""
import gzip
import io
import tempfile

import pytest

from repoio_ingest.files import TooLarge, UnreadableFile, read_table, rows_of, unpacked
from repoio_ingest.publish import Sender, Stuck
from repoio_ingest.raw import BadKey, from_rows, key_column

CSV = "\ufeffID,Name\n1,\"مكتبة, النور\"\n2,\"two\nlines\"\n\n".encode()


def _records(data: bytes):
    with unpacked(io.BytesIO(data), 10_000) as f:
        assert key_column(next(rows_of(f, "x.csv")), "id") == 0  # the header first, then the whole file again
        return from_rows(rows_of(f, "x.csv"), "ID")


def test_a_compressed_file_gives_the_same_records():
    plain, zipped = _records(CSV), _records(gzip.compress(CSV))
    assert plain == zipped and plain.total_rows == 2
    assert plain.records == {"1": {"ID": "1", "Name": "مكتبة, النور"}, "2": {"ID": "2", "Name": "two\nlines"}}
    assert read_table(CSV, "x.csv") == [["ID", "Name"], ["1", "مكتبة, النور"], ["2", "two\nlines"]]


def test_the_file_as_the_service_receives_it():
    f = tempfile.SpooledTemporaryFile(max_size=10)  # noqa: SIM115 — FastAPI's upload file, open for reading and writing
    f.write(gzip.compress(CSV))
    with unpacked(f, 10_000) as out:
        assert out.read() == CSV


def test_a_file_is_bounded_once_unpacked_and_a_broken_one_is_said():
    with pytest.raises(TooLarge):
        unpacked(io.BytesIO(gzip.compress(b"0" * 5_000_000)), 1_000_000)
    with pytest.raises(UnreadableFile):
        unpacked(io.BytesIO(gzip.compress(CSV)[:-12]), 10_000)
    with pytest.raises(UnreadableFile):
        list(rows_of(io.BytesIO(b"PK not a workbook"), "x.xlsx"))
    with pytest.raises(BadKey):
        key_column([], None)


class Queue:
    """A producer whose queue holds `room` messages; the broker takes one per poll with a wait while it works."""

    def __init__(self, room, works=True):
        self.room, self.works, self.waiting, self.now = room, works, [], 0.0

    def produce(self, topic, key, value, on_delivery):
        if len(self.waiting) >= self.room:
            raise BufferError("Local: Queue full")
        self.waiting.append(on_delivery)

    def poll(self, wait):
        self.now += wait
        if wait and self.works and self.waiting:
            self.waiting.pop(0)(None, None)


def test_a_full_queue_waits_and_every_record_is_sent():
    q = Queue(3)
    s = Sender(q, clock=lambda: q.now)
    for i in range(300):  # longer in all than the limit on standing still
        s.send("raw.customer", str(i), b"x")
    s.drain()
    assert s.sent == s.accepted == 300 and not s.errors


def test_a_queue_that_stops_fails_and_says_how_far_it_came():
    q = Queue(3, works=False)
    s = Sender(q, clock=lambda: q.now)
    for i in range(3):
        s.send("raw.customer", str(i), b"x")
    with pytest.raises(Stuck, match="after 0"):
        s.drain()  # left over is a failure, not success
