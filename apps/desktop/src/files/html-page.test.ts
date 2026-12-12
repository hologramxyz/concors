import { expect, it } from "vitest";
import { besidePath, isHtmlPath } from "./html-page";

it("knows a web page by its name", () => {
  expect(isHtmlPath("site/index.html")).toBe(true);
  expect(isHtmlPath("REPORT.HTM")).toBe(true);
  expect(isHtmlPath("notes.md")).toBe(false);
});

it("resolves only files beside the page, not addresses or paths outside the project", () => {
  expect(besidePath("style.css", "site/index.html")).toBe("site/style.css");
  expect(besidePath("./img/a%20b.png?v=2#x", "site/index.html")).toBe("site/img/a b.png");
  expect(besidePath("../shared/app.js", "site/pages/index.html")).toBe("site/shared/app.js");
  expect(besidePath("../../outside.js", "site/index.html")).toBeNull();
  expect(besidePath("https://cdn.example.com/x.js", "index.html")).toBeNull();
  expect(besidePath("//cdn.example.com/x.js", "index.html")).toBeNull();
  expect(besidePath("data:image/png;base64,AAAA", "index.html")).toBeNull();
  expect(besidePath("#top", "index.html")).toBeNull();
  expect(besidePath("/etc/passwd", "index.html")).toBeNull();
  expect(besidePath("../a.css", "/home/me/site/index.html")).toBe("/home/me/a.css");
  expect(besidePath("../../../../a.css", "/home/me/site/index.html")).toBeNull();
});
