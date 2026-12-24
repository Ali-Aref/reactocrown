import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ResizableInspector } from "@/components/ResizableInspector";
import type { InspectorPosition } from "@/lib/preferences-schema";

function InspectorHarness({
  initialPosition = "right",
  initialSize = 380,
  onClose = vi.fn(),
}: {
  initialPosition?: InspectorPosition;
  initialSize?: number;
  onClose?: () => void;
}) {
  const [position, setPosition] = useState<InspectorPosition>(initialPosition);
  const [size, setSize] = useState(initialSize);
  return (
    <div style={{ width: 1000, height: 700 }}>
      <ResizableInspector
        title="Test inspector"
        position={position}
        size={size}
        minSize={320}
        maxSize={760}
        onSizeCommit={setSize}
        onPositionChange={setPosition}
        onClose={onClose}
        footer={<button type="button">Footer action</button>}
      >
        <p>Inspector body</p>
      </ResizableInspector>
    </div>
  );
}

describe("ResizableInspector", () => {
  it("renders header, body and footer content", () => {
    render(<InspectorHarness />);
    expect(screen.getByRole("complementary", { name: "Test inspector" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Test inspector" })).toBeInTheDocument();
    expect(screen.getByText("Inspector body")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Footer action" })).toBeInTheDocument();
  });

  it("resizes with the keyboard separator and clamps to bounds", () => {
    render(<InspectorHarness />);
    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    expect(separator).toHaveAttribute("aria-orientation", "vertical");
    expect(separator).toHaveAttribute("aria-valuenow", "380");

    fireEvent.keyDown(separator, { key: "ArrowLeft" });
    expect(separator).toHaveAttribute("aria-valuenow", "396");

    fireEvent.keyDown(separator, { key: "ArrowRight", shiftKey: true });
    expect(separator).toHaveAttribute("aria-valuenow", "348");

    fireEvent.keyDown(separator, { key: "Home" });
    expect(separator).toHaveAttribute("aria-valuenow", "320");
    fireEvent.keyDown(separator, { key: "ArrowRight" });
    expect(separator).toHaveAttribute("aria-valuenow", "320");

    fireEvent.keyDown(separator, { key: "End" });
    expect(separator).toHaveAttribute("aria-valuenow", "760");
    fireEvent.keyDown(separator, { key: "ArrowLeft" });
    expect(separator).toHaveAttribute("aria-valuenow", "760");
  });

  it("commits a width once after a pointer drag", () => {
    render(<InspectorHarness />);
    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    fireEvent.pointerDown(separator, { button: 0, clientX: 600 });
    fireEvent.pointerMove(window, { clientX: 550 });
    expect(separator).toHaveAttribute("aria-valuenow", "430");
    fireEvent.pointerMove(window, { clientX: 9999 });
    expect(separator).toHaveAttribute("aria-valuenow", "320");
    fireEvent.pointerUp(window, { clientX: 560 });
    expect(separator).toHaveAttribute("aria-valuenow", "420");
  });

  it("docks to bottom, resizes horizontally and closes", () => {
    const onClose = vi.fn();
    render(<InspectorHarness initialPosition="bottom" initialSize={300} onClose={onClose} />);
    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    fireEvent.keyDown(separator, { key: "ArrowUp" });
    expect(separator).toHaveAttribute("aria-valuenow", "336");
    fireEvent.keyDown(separator, { key: "ArrowDown" });
    expect(separator).toHaveAttribute("aria-valuenow", "320");

    fireEvent.click(screen.getByRole("button", { name: "Dock inspector to right" }));
    expect(separator).toHaveAttribute("aria-orientation", "vertical");

    fireEvent.click(screen.getByRole("button", { name: "Close inspector" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
