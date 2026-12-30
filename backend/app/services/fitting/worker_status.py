"""Asking the Celery workers what they are doing, without blocking the API.

A question is a broadcast: it takes a second or so, in which the workers answer. Every open page
polls for its runs, so many requests ask the same thing at once. They share one answer here, which
a thread of its own gets, and wait for it no longer than a fixed time.

A caller must not hold a database connection while it waits: end the transaction before asking.
"""

from __future__ import annotations

import threading
import time
from typing import Callable, Generic, TypeVar

from ...celery_app import celery_app

T = TypeVar("T")

# How old an answer may be for a caller who names no time.
_FRESH_SECONDS = 3.0

_REPLY_SECONDS = 0.5


class Unanswered(Exception):
    """The broker could not be asked, or not in time. This says nothing about the runs."""


class _Asking(Generic[T]):
    """One question on its way, and then its answer."""

    def __init__(self, ask: Callable[[], T]) -> None:
        self.started = time.monotonic()
        self.done = threading.Event()
        self.value: T
        self.error: Exception | None = None
        # A daemon, so that a broker that hangs does not keep the API from ending
        threading.Thread(target=self._run, args=(ask,), name="ask-workers", daemon=True).start()

    def _run(self, ask: Callable[[], T]) -> None:
        try:
            self.value = ask()
        except Exception as exc:
            self.error = exc
        finally:
            self.done.set()


class SharedAnswer(Generic[T]):
    """The answer to one question, asked by one thread at a time whatever the number of callers."""

    def __init__(self, ask: Callable[[], T], limit: float) -> None:
        self._ask = ask
        self._limit = limit
        self._lock = threading.Lock()
        self._latest: _Asking[T] | None = None

    def get(self, asked_after: float | None = None) -> T:
        """The answer, after at most twice the limit. Raises ``Unanswered`` without one.

        ``asked_after`` is a time of ``time.monotonic()``: what the workers held before it does not
        count. Without it, an answer of the last seconds will do.
        """
        needed = time.monotonic() - _FRESH_SECONDS if asked_after is None else asked_after
        while True:
            with self._lock:
                asking = self._latest
                if asking is None or (asking.done.is_set() and asking.started < needed):
                    asking = self._latest = _Asking(self._ask)
            # Counted from the start of the question: once it is overdue, nobody waits for it
            if not asking.done.wait(max(0.0, asking.started + self._limit - time.monotonic())):
                raise Unanswered("the workers were not heard in time")
            if asking.started >= needed:
                break
        if asking.error is not None:
            raise Unanswered(str(asking.error)) from asking.error
        return asking.value


def broker_connection():
    """A connection of its own for a broadcast, to be used in a ``with`` statement.

    Without one, a broadcast takes a connection of Celery's pool and then waits, without a limit,
    for a second one to send with. A few at once hold the whole pool and wait for each other.

    After an answer, the Redis transport goes on reading for one more ``polling_interval``, a second
    by default. The next question on the connection could not hear its own answer until that ends.
    """
    return celery_app.connection_for_write(transport_options={"polling_interval": 0.1})


def _ask_held_task_ids() -> set[str]:
    with broker_connection() as connection:
        inspector = celery_app.control.inspect(timeout=_REPLY_SECONDS, connection=connection)
        # In the order a task moves, so that one that starts in between is not missed
        replies = [inspector.reserved() or {}, inspector.active() or {}]
    return {
        task["id"]
        for reply in replies
        for tasks in reply.values()
        for task in tasks or []
        if task.get("id")
    }


_held_task_ids = SharedAnswer(_ask_held_task_ids, limit=4.0)


def held_task_ids(asked_after: float | None = None) -> set[str]:
    """Ids of the tasks that workers run or have reserved (see ``SharedAnswer.get``)."""
    return _held_task_ids.get(asked_after)
