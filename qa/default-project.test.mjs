/**
 * Default project = the client's catch-all: counts every lead of the client.
 * Drives the real leadScope module.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
const SRC = new URL("../src", import.meta.url).href;
const { projectLeadCondition, projectExactLeadCondition, isDefaultProject } = await import(`${SRC}/pages/campaigns/utils/leadScope.js`);

const CLIENT = { type: "equals", attribute: "cClientNomen", value: "AbhishekJangidLaveekEstates" };

test("Default project counts the whole client, never matches on its name", () => {
  const p = { name: "AbhishekJangidLaveekEstates", clientNomen: "AbhishekJangidLaveekEstates", projectNomen: "Default" };
  assert.equal(isDefaultProject(p), true);
  assert.deepEqual(projectLeadCondition(p), CLIENT);
  assert.deepEqual(projectExactLeadCondition(p), CLIENT);
});

test("Default project with an empty clientNomen falls back to its name", () => {
  const p = { name: "AbhishekJangidLaveekEstates", clientNomen: "", projectNomen: "Default" };
  assert.deepEqual(projectLeadCondition(p), CLIENT);
});

test("empty projectNomen is Default too; 'default' in any case", () => {
  assert.equal(isDefaultProject({ projectNomen: "" }), true);
  assert.equal(isDefaultProject({ projectNomen: " default " }), true);
  assert.equal(isDefaultProject({ projectNomen: "MigsunRohini" }), false);
});

test("nothing to identify → match nothing, not everything", () => {
  const c = projectLeadCondition({ projectNomen: "Default", name: "", clientNomen: "" });
  assert.deepEqual(c, { type: "equals", attribute: "id", value: "__no_project_scope__" });
});

test("a real project is unchanged: client AND exact project", () => {
  const c = projectLeadCondition({ name: "X Migsun", clientNomen: "Shubham", projectNomen: "MigsunRohini" });
  assert.equal(c.type, "and");
  assert.deepEqual(c.value[0], { type: "equals", attribute: "cClientNomen", value: "Shubham" });
  assert.equal(c.value[1].type, "or");
  assert.ok(c.value[1].value.some((x) => x.attribute === "cProject" && x.value === "MigsunRohini"));
});
