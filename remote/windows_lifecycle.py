"""Wait for an assigned Windows VM. Never count scheduler time as desktop time."""
import time

QUEUE_SECONDS = 360
INSTALL_SECONDS = 195


def allocated(box, requested, stopped, announce, now=time.time, sleep=time.sleep):
    """Wait for a running sandbox, with cancellation before any file transfer."""
    assigned = False
    while now() - requested < QUEUE_SECONDS and not stopped():
        status = box.status()
        state = status.state.value
        if state in ("terminating", "terminated"):
            return None
        if state == "ready" and status.is_running:
            if stopped() or now() - requested >= QUEUE_SECONDS:
                return None
            return status
        if state in ("scheduled", "starting") and not assigned:
            assigned = True
            announce()
        sleep(2)
    return None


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
        raise TimeoutError("Windows session expired")
    return max(int(requested), end - limit), end
