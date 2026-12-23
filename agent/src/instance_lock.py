"""Single-instance lock management for Centralized Printer Monitoring Agent.

Prevents multiple concurrent monitoring agent processes on the same host from
interfering with printer polling, heartbeat synchronization, or local identity.
"""

from contextlib import AbstractContextManager
import json
import logging
import os
from pathlib import Path
import sys
import time
from typing import Any, Dict, Optional

logger = logging.getLogger("printer_agent.instance_lock")

LOCK_FILE_NAME = "agent.lock"


class InstanceLockError(Exception):
    """Base exception for instance lock operations."""


class InstanceAlreadyRunningError(InstanceLockError):
    """Raised when another active agent process is already holding the instance lock."""

    def __init__(self, pid: int, details: Optional[Dict[str, Any]] = None):
        self.pid = pid
        self.details = details or {}
        super().__init__(
            f"Another agent process is already running on this host (PID: {pid}). "
            f"Terminating to prevent duplicate polling and state conflict."
        )


def is_process_alive(pid: int) -> bool:
    """Check whether a process with the given PID is currently active on the host.

    Works cross-platform on both Windows and POSIX operating systems.
    """
    if pid <= 0:
        return False

    if sys.platform == "win32":
        try:
            import ctypes
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            STILL_ACTIVE = 259
            
            kernel32 = ctypes.windll.kernel32
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if not handle:
                return False
            
            exit_code = ctypes.c_ulong()
            success = kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code))
            kernel32.CloseHandle(handle)
            
            if success:
                return exit_code.value == STILL_ACTIVE
            return False
        except Exception:
            # Fallback or error checking Windows process
            return False
    else:
        try:
            # Signal 0 does not kill the process, but performs error checking on its existence
            os.kill(pid, 0)
            return True
        except ProcessLookupError:
            return False
        except PermissionError:
            # Process exists but is owned by another user/root
            return True
        except Exception:
            return False


class InstanceLock(AbstractContextManager):
    """Manages an exclusive host process lock file with automatic stale lock detection.

    Attributes:
        lock_path: Absolute path to the lock file.
        is_acquired: True if lock is currently held by this process.
    """

    def __init__(self, data_dir: Path, lock_filename: str = LOCK_FILE_NAME):
        self.data_dir = Path(data_dir)
        self.lock_path = self.data_dir / lock_filename
        self._file_fd: Optional[int] = None
        self._is_acquired: bool = False

    @property
    def is_acquired(self) -> bool:
        return self._is_acquired

    def acquire(self) -> None:
        """Acquire the single-instance lock.

        Raises:
            InstanceAlreadyRunningError: If another active process holds the lock.
            InstanceLockError: If filesystem errors prevent lock acquisition.
        """
        if self._is_acquired:
            return

        try:
            self.data_dir.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise InstanceLockError(f"Failed to create agent data directory '{self.data_dir}': {exc}") from exc

        # 1. Check if existing lock file exists and examine its PID
        if self.lock_path.exists():
            stale = False
            existing_pid: Optional[int] = None
            lock_data: Dict[str, Any] = {}

            try:
                with open(self.lock_path, "r", encoding="utf-8") as f:
                    content = f.read().strip()
                    if content:
                        lock_data = json.loads(content)
                        existing_pid = lock_data.get("pid")
            except (json.JSONDecodeError, OSError) as read_err:
                logger.warning("Unreadable or corrupted lock file detected: %s. Treating as stale.", read_err)
                stale = True

            if existing_pid is not None:
                if existing_pid == os.getpid():
                    # Same process already holds it
                    self._is_acquired = True
                    return

                if is_process_alive(existing_pid):
                    logger.error(
                        "Active agent process already running with PID %d (started: %s).",
                        existing_pid,
                        lock_data.get("acquired_at", "unknown"),
                    )
                    raise InstanceAlreadyRunningError(pid=existing_pid, details=lock_data)
                else:
                    logger.warning(
                        "Found stale lock file from inactive PID %d. Reclaiming lock for PID %d.",
                        existing_pid,
                        os.getpid(),
                    )
                    stale = True

            if stale:
                try:
                    self.lock_path.unlink(missing_ok=True)
                except OSError as rm_err:
                    logger.warning("Could not remove stale lock file: %s", rm_err)

        # 2. Acquire platform file lock
        try:
            fd = os.open(str(self.lock_path), os.O_RDWR | os.O_CREAT, 0o600)
            self._file_fd = fd

            # Attempt non-blocking platform lock
            if sys.platform != "win32":
                import fcntl
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except (BlockingIOError, OSError) as lock_exc:
                    os.close(fd)
                    self._file_fd = None
                    raise InstanceAlreadyRunningError(pid=-1) from lock_exc
            else:
                # Windows msvcrt locking
                try:
                    import msvcrt
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                except (IOError, OSError) as lock_exc:
                    os.close(fd)
                    self._file_fd = None
                    raise InstanceAlreadyRunningError(pid=-1) from lock_exc

            # Write current process metadata to lock file
            payload = {
                "pid": os.getpid(),
                "hostname": os.environ.get("COMPUTERNAME") or os.uname().nodename if hasattr(os, "uname") else "unknown",
                "acquired_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "platform": sys.platform,
            }
            os.ftruncate(fd, 0)
            os.lseek(fd, 0, os.SEEK_SET)
            os.write(fd, json.dumps(payload, indent=2).encode("utf-8"))
            os.fsync(fd)

            self._is_acquired = True
            logger.debug("Successfully acquired instance lock (PID: %d) at %s", os.getpid(), self.lock_path)

        except InstanceAlreadyRunningError:
            raise
        except Exception as exc:
            if self._file_fd is not None:
                try:
                    os.close(self._file_fd)
                except Exception:
                    pass
                self._file_fd = None
            raise InstanceLockError(f"Failed to acquire instance lock at '{self.lock_path}': {exc}") from exc

    def release(self) -> None:
        """Release the instance lock and remove the lock file."""
        if not self._is_acquired:
            return

        if self._file_fd is not None:
            try:
                if sys.platform != "win32":
                    import fcntl
                    fcntl.flock(self._file_fd, fcntl.LOCK_UN)
                else:
                    try:
                        import msvcrt
                        msvcrt.locking(self._file_fd, msvcrt.LK_UNLCK, 1)
                    except Exception:
                        pass
            except Exception as exc:
                logger.debug("Error unlocking file descriptor: %s", exc)

            try:
                os.close(self._file_fd)
            except Exception as exc:
                logger.debug("Error closing lock file descriptor: %s", exc)
            self._file_fd = None

        try:
            if self.lock_path.exists():
                self.lock_path.unlink()
        except Exception as exc:
            logger.debug("Error unlinking lock file '%s': %s", self.lock_path, exc)

        self._is_acquired = False
        logger.debug("Released instance lock at %s", self.lock_path)

    def __enter__(self) -> "InstanceLock":
        self.acquire()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.release()
