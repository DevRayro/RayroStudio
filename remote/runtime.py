"""Account for the lifetime of one disposable Studio process."""
import time

START_LIMIT = 40


def window_times(status, limit, requested, now=time.time):
    """Use Modal's own deadline. Never grant more time than the VM limit."""
    seen = int(now())
    expiry = getattr(status, "deadline", None)
    if expiry is not None:
        end = min(int(expiry.timestamp()), seen + limit)
    else:
        since = int(status.since.timestamp())
        end = min(max(int(requested), since), seen) + limit
    if end <= seen:
        raise TimeoutError("Studio session expired")
    return max(int(requested), end - limit), end
