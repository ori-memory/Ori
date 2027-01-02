"""A fixed Windows UI Automation bridge for approved application windows."""

import ctypes
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import psutil  # type: ignore[import-untyped]

from ori_api.friday_models import DesktopOperation

_AUTOMATION = r"""
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
$root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$request.handle)
if ($null -eq $root -or $root.Current.ProcessId -ne $request.process) { throw 'Window changed' }
if ($request.action -eq 'activate') {
    $shell = New-Object -ComObject WScript.Shell
    @{Activated = [bool]$shell.AppActivate([int]$request.process)} | ConvertTo-Json -Compress
    return
}
$walker = [Windows.Automation.TreeWalker]::ControlViewWalker
$nodes = [Collections.Generic.Queue[Windows.Automation.AutomationElement]]::new()
$nodes.Enqueue($root)
$controls = [Collections.Generic.List[object]]::new()
for ($seen = 0; $nodes.Count -gt 0 -and $seen -lt 150 -and $controls.Count -lt 28; $seen++) {
    $node = $nodes.Dequeue()
    if ($node.Current.ProcessId -ne $request.process -or $node.Current.IsPassword) { continue }
    if ($nodes.Count -lt 150) {
        $child = $walker.GetFirstChild($node)
        for ($i = 0; $null -ne $child -and $i -lt 35; $i++) {
            $nodes.Enqueue($child)
            $child = $walker.GetNextSibling($child)
        }
    }
    $type = $node.Current.ControlType.ProgrammaticName
    if ($type -notin @('ControlType.Button','ControlType.MenuItem','ControlType.TabItem',
        'ControlType.TreeItem','ControlType.CheckBox','ControlType.RadioButton',
        'ControlType.ToolBar','ControlType.ComboBox','ControlType.Hyperlink')) { continue }
    if ($node.Current.IsOffscreen -or -not $node.Current.IsEnabled) { continue }
    $controlId = $node.GetRuntimeId() -join ':'
    $label = $node.Current.Name
    if (-not $controlId -or -not $label) { continue }
    if ($request.action -eq 'focus' -and $controlId -eq $request.control) {
        if (-not $node.Current.IsKeyboardFocusable) { throw 'Control cannot be focused' }
        $node.SetFocus()
        if (-not $node.Current.HasKeyboardFocus) { throw 'Focus was not verified' }
        @{Focused = $true} | ConvertTo-Json -Compress
        return
    }
    $controls.Add(@{ key = $controlId; name = $label.Substring(0, [Math]::Min(100, $label.Length))
        role = $type.Substring(12); focusable = $node.Current.IsKeyboardFocusable })
}
if ($request.action -eq 'focus') { throw 'Control changed' }
@{Controls = $controls.ToArray()} | ConvertTo-Json -Compress -Depth 3
"""


def _id(*parts: int) -> str:
    return hashlib.sha256(":".join(str(part) for part in parts).encode()).hexdigest()[:16]


class AppInteraction:
    def __init__(self) -> None:
        self.controls: dict[tuple[str, str], str] = {}

    def run(self, executable: Path, request: DesktopOperation) -> dict[str, Any]:
        if sys.platform != "win32" or request.app not in {"code", "notepad", "explorer"}:
            raise ValueError("Choose an approved Windows application with accessibility support.")
        user32 = ctypes.windll.user32
        windows: dict[str, tuple[int, int]] = {}

        def collect(handle: int, _data: int) -> bool:
            process_id = ctypes.c_ulong()
            user32.GetWindowThreadProcessId(ctypes.c_void_p(handle), ctypes.byref(process_id))
            if not user32.IsWindowVisible(ctypes.c_void_p(handle)):
                return True
            try:
                process = psutil.Process(process_id.value)
                if Path(process.exe()).resolve() == executable.resolve():
                    windows[_id(handle, process_id.value, int(process.create_time()))] = (
                        handle,
                        process_id.value,
                    )
            except (OSError, psutil.Error):
                pass
            return len(windows) < 8

        callback = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)(collect)
        user32.EnumWindows(callback, None)
        if not request.window:
            if request.action != "controls":
                raise ValueError("Inspect the application's windows before selecting one.")
            if len(windows) != 1:
                return {"app": request.app, "windows": list(windows)}
            window = next(iter(windows))
        else:
            window = request.window
        if window not in windows:
            raise ValueError("That approved application window is no longer available.")
        handle, process_id = windows[window]
        control = self.controls.get((window, request.control))
        if request.action == "focus" and control is None:
            raise ValueError("Inspect the window before focusing a listed control.")
        executable_path = Path(os.environ.get("SYSTEMROOT", r"C:\Windows"))
        powershell = executable_path / "System32/WindowsPowerShell/v1.0/powershell.exe"
        result = subprocess.run(
            [str(powershell), "-NoProfile", "-NonInteractive", "-Command", _AUTOMATION],
            input=json.dumps(
                {
                    "handle": handle,
                    "process": process_id,
                    "action": request.action,
                    "control": control,
                }
            ).encode(),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=8,
            creationflags=subprocess.CREATE_NO_WINDOW,
            check=False,
        )
        if result.returncode:
            raise ValueError("Windows could not access the requested window or control.")
        detail = json.loads(result.stdout.decode("utf-8-sig"))
        if request.action == "activate":
            user32.GetForegroundWindow.restype = ctypes.c_void_p
            if not detail["Activated"] or user32.GetForegroundWindow() != handle:
                raise ValueError("Windows did not foreground the selected window.")
            return {"app": request.app, "window": window, "active": True}
        if request.action == "focus":
            return {"app": request.app, "window": window, "control_focused": True}
        self.controls = {
            (window, hashlib.sha256(item["key"].encode()).hexdigest()[:16]): item["key"]
            for item in detail.get("Controls") or []
        }
        return {
            "app": request.app,
            "window": window,
            "controls": [
                {
                    "id": hashlib.sha256(item["key"].encode()).hexdigest()[:16],
                    "role": item["role"],
                    "name": item["name"],
                    "focusable": item["focusable"],
                }
                for item in detail.get("Controls") or []
            ],
        }
