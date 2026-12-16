import sys

# `run.py` starts the mastering job; `run.py runs` the heavy-runs worker (training, re-match previews)
if __name__ == "__main__":
    if sys.argv[1:] == ["runs"]:
        from repoio_stream.runs import main
    else:
        from repoio_stream.job import main
    main()
