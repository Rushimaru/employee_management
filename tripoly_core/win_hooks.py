"""Windows startup registration, shutdown hooks, and native Win32 System Tray icon."""

from __future__ import annotations

import atexit
import os
import subprocess
import sys
import threading
from pathlib import Path
from typing import Callable


def startup_shortcut_path() -> Path:
    """Return standard Windows user Startup folder shortcut path."""
    appdata = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(appdata) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / "TRIPOLY Employee.lnk"


def is_windows_startup_enabled() -> bool:
    if sys.platform != "win32":
        return False
    return startup_shortcut_path().exists()


def enable_windows_startup(target_exe: str | None = None, arguments: str = "", working_dir: str | None = None) -> bool:
    """Create a transparent user-visible Windows Startup shortcut."""
    if sys.platform != "win32":
        return False
    lnk = startup_shortcut_path()
    lnk.parent.mkdir(parents=True, exist_ok=True)
    if target_exe is None:
        if getattr(sys, "frozen", False):
            target_exe = sys.executable
            working_dir = working_dir or str(Path(sys.executable).parent)
        else:
            py_dir = Path(sys.executable).parent
            pythonw = py_dir / "pythonw.exe"
            target_exe = str(pythonw if pythonw.exists() else Path(sys.executable))
            repo_root = Path(__file__).resolve().parent.parent
            arguments = arguments or "-m employee_app.main"
            working_dir = working_dir or str(repo_root)
    working_dir = working_dir or str(Path(target_exe).parent)

    ps = (
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut('{lnk}');"
        "$s.TargetPath = '{target}';"
        "$s.Arguments = '{args}';"
        "$s.WorkingDirectory = '{wd}';"
        "$s.Description = 'TRIPOLY Employee Transparent Work Tracker';"
        "$s.Save()"
    ).format(
        lnk=str(lnk).replace("'", "''"),
        target=str(target_exe).replace("'", "''"),
        args=str(arguments).replace("'", "''"),
        wd=str(working_dir).replace("'", "''"),
    )
    try:
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps],
            check=True,
            capture_output=True,
            creationflags=creationflags,
        )
        return True
    except Exception:
        return False


def disable_windows_startup() -> bool:
    if sys.platform != "win32":
        return False
    lnk = startup_shortcut_path()
    try:
        if lnk.exists():
            lnk.unlink()
        return True
    except Exception:
        return False


def _create_tray_ico(app_dir: Path | None = None) -> Path:
    """Return the high-DPI branded .ico file for the System Tray."""
    from .ui_theme import ensure_brand_assets

    return ensure_brand_assets(app_dir)["tray_ico"]


def install_tk_shutdown_hook(tk_root, on_shutdown: Callable[[str], None]) -> None:
    """Intercept Windows WM_QUERYENDSESSION / WM_ENDSESSION and process exit to save logout."""
    atexit.register(lambda: on_shutdown("shutdown"))
    if sys.platform != "win32":
        return
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        WM_QUERYENDSESSION = 0x0011
        WM_ENDSESSION = 0x0016
        GWLP_WNDPROC = -4
        ENDSESSION_LOGOFF = 0x80000000

        is_64 = ctypes.sizeof(ctypes.c_void_p) == 8
        LONG_PTR = ctypes.c_longlong if is_64 else ctypes.c_long
        WNDPROC = ctypes.WINFUNCTYPE(LONG_PTR, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)

        SetWindowLongPtr = user32.SetWindowLongPtrW if is_64 else user32.SetWindowLongW
        SetWindowLongPtr.argtypes = [wintypes.HWND, ctypes.c_int, WNDPROC]
        SetWindowLongPtr.restype = LONG_PTR
        CallWindowProc = user32.CallWindowProcW
        CallWindowProc.argtypes = [LONG_PTR, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        CallWindowProc.restype = LONG_PTR

        tk_root.update_idletasks()
        hwnd = int(tk_root.winfo_id())
        old_proc = None

        def py_wnd_proc(h, msg, wparam, lparam):
            if msg == WM_QUERYENDSESSION:
                reason = "logoff" if (int(lparam) & ENDSESSION_LOGOFF) else "shutdown"
                try:
                    on_shutdown(reason)
                except Exception:
                    pass
                return 1
            if msg == WM_ENDSESSION and wparam:
                reason = "logoff" if (int(lparam) & ENDSESSION_LOGOFF) else "shutdown"
                try:
                    on_shutdown(reason)
                except Exception:
                    pass
                return 0
            return CallWindowProc(old_proc, h, msg, wparam, lparam)

        wnd_proc_ref = WNDPROC(py_wnd_proc)
        old_proc = SetWindowLongPtr(hwnd, GWLP_WNDPROC, wnd_proc_ref)
        # Keep references alive on root so GC never collects the callback!
        setattr(tk_root, "_tripoly_wndproc_ref", wnd_proc_ref)
        setattr(tk_root, "_tripoly_old_wndproc", old_proc)
    except Exception:
        pass


class NativeTrayIcon:
    """Visible Windows System Tray icon using native Shell_NotifyIconW (zero external deps)."""

    def __init__(
        self,
        tooltip: str,
        menu_items: list[tuple[str, Callable[[], None]]],
        on_double_click: Callable[[], None] | None = None,
    ) -> None:
        self.tooltip = tooltip[:120]
        self.menu_items = menu_items
        self.on_double_click = on_double_click
        self._thread: threading.Thread | None = None
        self._hwnd = None
        self._running = False

    def start(self) -> None:
        if sys.platform != "win32" or self._running:
            return
        self._running = True
        self._thread = threading.Thread(target=self._run_loop, daemon=True)
        self._thread.start()

    def update_tooltip(self, text: str) -> None:
        self.tooltip = (text or "")[:120]
        if sys.platform != "win32" or not self._hwnd:
            return
        try:
            self._modify_icon(self.tooltip)
        except Exception:
            pass

    def stop(self) -> None:
        self._running = False
        if sys.platform == "win32" and self._hwnd:
            try:
                import ctypes

                ctypes.windll.user32.PostMessageW(self._hwnd, 0x0010, 0, 0)  # WM_CLOSE
            except Exception:
                pass

    def _modify_icon(self, tooltip: str) -> None:
        import ctypes
        from ctypes import wintypes

        class NOTIFYICONDATAW(ctypes.Structure):
            _fields_ = [
                ("cbSize", wintypes.DWORD),
                ("hWnd", wintypes.HWND),
                ("uID", wintypes.UINT),
                ("uFlags", wintypes.UINT),
                ("uCallbackMessage", wintypes.UINT),
                ("hIcon", wintypes.HICON),
                ("szTip", wintypes.WCHAR * 128),
            ]

        nid = NOTIFYICONDATAW()
        nid.cbSize = ctypes.sizeof(nid)
        nid.hWnd = self._hwnd
        nid.uID = 1001
        nid.uFlags = 0x00000004  # NIF_TIP
        nid.szTip = tooltip[:127]
        ctypes.windll.shell32.Shell_NotifyIconW(0x00000001, ctypes.byref(nid))  # NIM_MODIFY

    def _run_loop(self) -> None:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        shell32 = ctypes.windll.shell32
        kernel32 = ctypes.windll.kernel32

        WM_DESTROY = 0x0002
        WM_COMMAND = 0x0111
        WM_USER = 0x0400
        WM_TRAYICON = WM_USER + 20
        WM_LBUTTONDBLCLK = 0x0203
        WM_RBUTTONUP = 0x0205
        NIM_ADD = 0x00000000
        NIM_DELETE = 0x00000002
        NIF_MESSAGE = 0x00000001
        NIF_ICON = 0x00000002
        NIF_TIP = 0x00000004
        IMAGE_ICON = 1
        LR_LOADFROMFILE = 0x00000010
        MF_STRING = 0x00000000
        TPM_BOTTOMALIGN = 0x0020
        TPM_LEFTALIGN = 0x0000

        is_64 = ctypes.sizeof(ctypes.c_void_p) == 8
        LONG_PTR = ctypes.c_longlong if is_64 else ctypes.c_long
        WNDPROC = ctypes.WINFUNCTYPE(LONG_PTR, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)

        class WNDCLASSW(ctypes.Structure):
            _fields_ = [
                ("style", wintypes.UINT),
                ("lpfnWndProc", WNDPROC),
                ("cbClsExtra", ctypes.c_int),
                ("cbWndExtra", ctypes.c_int),
                ("hInstance", wintypes.HINSTANCE),
                ("hIcon", wintypes.HICON),
                ("hCursor", wintypes.HANDLE),
                ("hbrBackground", wintypes.HBRUSH),
                ("lpszMenuName", wintypes.LPCWSTR),
                ("lpszClassName", wintypes.LPCWSTR),
            ]

        class NOTIFYICONDATAW(ctypes.Structure):
            _fields_ = [
                ("cbSize", wintypes.DWORD),
                ("hWnd", wintypes.HWND),
                ("uID", wintypes.UINT),
                ("uFlags", wintypes.UINT),
                ("uCallbackMessage", wintypes.UINT),
                ("hIcon", wintypes.HICON),
                ("szTip", wintypes.WCHAR * 128),
            ]

        class POINT(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

        ico_path = str(_create_tray_ico())
        hicon = user32.LoadImageW(None, ico_path, IMAGE_ICON, 32, 32, LR_LOADFROMFILE)
        if not hicon:
            hicon = user32.LoadIconW(None, 32512)

        def wnd_proc(hwnd, msg, wparam, lparam):
            if msg == WM_TRAYICON:
                if lparam == WM_LBUTTONDBLCLK and self.on_double_click:
                    self.on_double_click()
                elif lparam == WM_RBUTTONUP:
                    pt = POINT()
                    user32.GetCursorPos(ctypes.byref(pt))
                    hmenu = user32.CreatePopupMenu()
                    for idx, (label, _) in enumerate(self.menu_items, start=1):
                        user32.AppendMenuW(hmenu, MF_STRING, idx, label)
                    user32.SetForegroundWindow(hwnd)
                    user32.TrackPopupMenu(hmenu, TPM_LEFTALIGN | TPM_BOTTOMALIGN, pt.x, pt.y, 0, hwnd, None)
                    user32.DestroyMenu(hmenu)
                return 0
            if msg == WM_COMMAND:
                cmd_id = wparam & 0xFFFF
                if 1 <= cmd_id <= len(self.menu_items):
                    _, cb = self.menu_items[cmd_id - 1]
                    try:
                        cb()
                    except Exception:
                        pass
                return 0
            if msg == WM_DESTROY:
                user32.PostQuitMessage(0)
                return 0
            return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

        wnd_proc_cb = WNDPROC(wnd_proc)
        hinst = kernel32.GetModuleHandleW(None)
        class_name = f"TripolyTrayClass_{os.getpid()}"
        wc = WNDCLASSW()
        wc.lpfnWndProc = wnd_proc_cb
        wc.hInstance = hinst
        wc.lpszClassName = class_name
        user32.RegisterClassW(ctypes.byref(wc))

        hwnd = user32.CreateWindowExW(0, class_name, "TRIPOLY Tray", 0, 0, 0, 0, 0, None, None, hinst, None)
        self._hwnd = hwnd

        nid = NOTIFYICONDATAW()
        nid.cbSize = ctypes.sizeof(nid)
        nid.hWnd = hwnd
        nid.uID = 1001
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP
        nid.uCallbackMessage = WM_TRAYICON
        nid.hIcon = hicon
        nid.szTip = self.tooltip[:127]
        shell32.Shell_NotifyIconW(NIM_ADD, ctypes.byref(nid))

        msg = wintypes.MSG()
        while self._running and user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))

        shell32.Shell_NotifyIconW(NIM_DELETE, ctypes.byref(nid))
        self._hwnd = None
