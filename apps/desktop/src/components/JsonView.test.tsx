import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JsonView } from "@/components/JsonView";

describe("JsonView", () => {
  it("renders pretty-printed, syntax-tokenized JSON", () => {
    render(
      <JsonView value={{ name: "demo", count: 3, active: true, empty: null, tags: ["a", "b"] }} />,
    );
    const view = screen.getByTestId("json-view");
    expect(view).toHaveTextContent('"name": "demo"');
    expect(view).toHaveTextContent('"count": 3');
    expect(view).toHaveTextContent('"active": true');
    expect(view).toHaveTextContent('"empty": null');
    expect(view.querySelector(".text-syntax-key")).toHaveTextContent('"name"');
    expect(view.querySelector(".text-syntax-string")).toHaveTextContent('"demo"');
    expect(view.querySelector(".text-syntax-number")).toHaveTextContent("3");
    expect(view.querySelector(".text-syntax-boolean")).toHaveTextContent("true");
    expect(view.querySelector(".text-syntax-null")).toHaveTextContent("null");
  });

  it("handles circular values without throwing", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    render(<JsonView value={circular} />);
    expect(screen.getByTestId("json-view")).toHaveTextContent(
      "[Value could not be serialized for preview]",
    );
  });
});
