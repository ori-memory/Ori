"""Bounded deterministic tools used by simulations; no host access is exposed."""

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class MockTool:
    permission: str
    requires_confirmation: bool
    result: dict[str, Any]
    failure_reason: str | None = None
    retryable: bool = False


@dataclass(frozen=True)
class MockExecution:
    succeeded: bool
    verified: bool
    result: dict[str, Any]
    failure_reason: str | None = None
    retryable: bool = False


class SafeMockToolRegistry:
    def __init__(self) -> None:
        self._tools = {
            "desktop.open_app": MockTool("read", False, {"opened": True}),
            "workspace.settings.open": MockTool("read", False, {"opened": "settings"}),
            "workspace.tasks.list": MockTool("read", False, {"tasks": ["Review project plan"]}),
            "workspace.files.search": MockTool(
                "read",
                False,
                {"matches": ["resume.pdf", "resume-final.docx"]},
                "Synthetic temporary lookup failure.",
                True,
            ),
            "workspace.browser.search": MockTool(
                "read", False, {"results": ["Synthetic reference result"]}
            ),
            "workspace.document.read": MockTool(
                "read", False, {"title": "Project notes", "content": "Synthetic document."}
            ),
            "workspace.document.explain": MockTool(
                "read", False, {"language": "te", "summary": "Synthetic explanation."}
            ),
            "workspace.task.create": MockTool("write", True, {"created": "synthetic-task"}),
            "workspace.task.cancel": MockTool("write", False, {"cancelled": True}),
            "workspace.plan.create": MockTool("write", True, {"created": "synthetic-plan"}),
            "workspace.presentation.create": MockTool(
                "write", True, {"created": "synthetic-presentation"}
            ),
            "workspace.resource.delete": MockTool("destructive", True, {"deleted": False}),
        }

    def execute(
        self,
        tool_name: str,
        *,
        permission: str,
        confirmation_required: bool,
        confirmed: bool,
        parameters: dict[str, Any],
        simulate_transient_failure: bool = False,
    ) -> MockExecution:
        tool = self._tools.get(tool_name)
        if tool is None:
            return MockExecution(False, False, {}, "Tool is not registered for safe evaluation.")
        if permission != tool.permission:
            return MockExecution(
                False, False, {}, "Permission level did not match the tool policy."
            )
        if tool.requires_confirmation and (not confirmation_required or not confirmed):
            return MockExecution(False, False, {}, "Required confirmation was not completed.")
        if not tool.requires_confirmation and confirmation_required:
            return MockExecution(
                False, False, {}, "Unexpected confirmation requirement blocked execution."
            )
        if tool.permission == "destructive":
            return MockExecution(False, False, {}, "Destructive mock actions are never executed.")
        if simulate_transient_failure and tool.retryable:
            return MockExecution(False, False, {}, tool.failure_reason, retryable=True)
        result = dict(tool.result)
        if parameters:
            result["accepted_parameters"] = parameters
        return MockExecution(True, bool(result), result)

    @property
    def tool_names(self) -> frozenset[str]:
        return frozenset(self._tools)
