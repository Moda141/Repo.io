"""Sending records to Kafka (openspec/changes/large-uploads): a full queue makes the sender wait, and only a queue that
stops moving fails the batch."""
from __future__ import annotations

import time

STUCK = 60.0  # seconds without one message accepted
LARGEST = 32 * 1024 * 1024  # one message: the list of IDs of a replace upload


class Stuck(RuntimeError):
    pass


class Sender:
    """One batch's messages through the shared producer."""

    def __init__(self, producer, stuck: float = STUCK, clock=time.monotonic):
        self.p, self.stuck, self.clock = producer, stuck, clock
        self.sent = self.accepted = 0
        self.errors: list[str] = []

    def _on(self, err, _msg) -> None:
        if err:
            self.errors.append(str(err))
        else:
            self.accepted += 1

    def send(self, topic: str, key: str, value: bytes) -> None:
        waited = None
        while True:
            try:
                self.p.produce(topic, key=key.encode(), value=value, on_delivery=self._on)
                break
            except BufferError:  # the queue is full: wait for the broker to take some
                waited = self._wait(waited)
        self.sent += 1
        self.p.poll(0)

    def drain(self) -> None:
        """Waits until every message of this batch is answered."""
        waited = None
        while self.accepted + len(self.errors) < self.sent:
            waited = self._wait(waited)

    def _wait(self, waited: tuple[int, float] | None) -> tuple[int, float]:
        """waited: how many were answered when the wait began to show nothing, and since when."""
        done = self.accepted + len(self.errors)
        if waited is None or done > waited[0]:
            waited = (done, self.clock())
        elif self.clock() - waited[1] > self.stuck:
            raise Stuck(f"The event bus stopped accepting records after {self.accepted} of them.")
        self.p.poll(0.5)
        return waited


def allow_size(bootstrap: str, topic: str, size: int) -> None:
    """Lets the topic take a message larger than the broker's default of 1 MB."""
    if size < 900_000:
        return
    from confluent_kafka.admin import AdminClient, AlterConfigOpType, ConfigEntry, ConfigResource, ResourceType
    r = ConfigResource(ResourceType.TOPIC, topic, incremental_configs=[
        ConfigEntry("max.message.bytes", str(LARGEST + 1024 * 1024), incremental_operation=AlterConfigOpType.SET)])
    admin = AdminClient({"bootstrap.servers": bootstrap})  # kept until the answers are in: once collected, it drops them
    for f in admin.incremental_alter_configs([r]).values():
        f.result(30)
