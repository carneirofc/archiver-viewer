import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { open } from "./openApp";

const WITH_DARK = { name: "One", picture: "one.png", darkPicture: "one-dark.png" };
const WITHOUT_DARK = { name: "Two", picture: "two.png" };
const pictures = () => screen.queryAllByRole("img").map((logo) => logo.getAttribute("src"));

test("the title and the logos are those of the installation", async () => {
  await open("", undefined, { title: "My Lab", logos: [WITHOUT_DARK] });
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("My Lab");
  expect(screen.getByRole("img", { name: "Two" })).toHaveAttribute("src", "two.png");
});

test("dark versions are used in the dark theme only", async () => {
  const { user } = await open("", undefined, { logos: [WITH_DARK] });
  expect(pictures()).toEqual(["one-dark.png"]);
  await user.click(screen.getByRole("button", { name: "Light theme" }));
  expect(pictures()).toEqual(["one.png"]);
});

test("when a logo has no dark version, all keep the one for a light background", async () => {
  await open("", undefined, { logos: [WITH_DARK, WITHOUT_DARK] });
  expect(pictures()).toEqual(["one.png", "two.png"]);
});

test("without logos nothing takes their place", async () => {
  await open("", undefined, { logos: [] });
  expect(pictures()).toEqual([]);
});
