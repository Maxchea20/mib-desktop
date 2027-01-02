import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { workerNamesFrom, hasExplicitName, workerNameFrom, canRun, profileDirFor, pickWorkerRow } from "./identity.mjs";

test("no name means Woody, so the normal start-up is unchanged", () => {
  assert.equal(workerNameFrom([], {}), "Woody");
  assert.equal(workerNameFrom(["node", "worker.mjs"], {}), "Woody");
});

test("the name comes from --name, --name=, or MIB_WORKER_NAME, tidied", () => {
  assert.equal(workerNameFrom(["--name", "becky"], {}), "Becky");
  assert.equal(workerNameFrom(["--name=Becky"], {}), "Becky");
  assert.equal(workerNameFrom([], { MIB_WORKER_NAME: "Becky" }), "Becky");
  assert.equal(workerNameFrom(["--name", "Becky"], { MIB_WORKER_NAME: "Other" }), "Becky");
  assert.equal(workerNameFrom(["--name", "../../x;rm -rf"], {}), "Xrm -rf".slice(0, 30));
  assert.equal(workerNameFrom(["--name", "   "], {}), "Woody");
});

test("Becky takes only intake and iProperty jobs; Woody takes neither", () => {
  assert.equal(canRun("Woody", "facebook_group_post"), true);
  assert.equal(canRun("Woody", "facebook_profile_post"), true);
  assert.equal(canRun("Patty", "facebook_profile_post"), false);
  assert.equal(canRun("Becky", "facebook_profile_post"), false);
  assert.equal(canRun("Woody", "iproperty_create_listing"), false);
  assert.equal(canRun("MIB Desktop", "iproperty_create_listing"), false);
  assert.equal(canRun("Becky", "iproperty_create_listing"), true);
  assert.equal(canRun("Becky", "google_business_post"), false);
  assert.equal(canRun("Woody", "google_business_post"), true);
  assert.equal(canRun("Woody", "generate_property_video"), true);
  assert.equal(canRun("Woody", "listing_intake"), false);
  assert.equal(canRun("Becky", "listing_intake"), true);
  assert.equal(canRun("Becky", "facebook_group_post"), false);
  assert.equal(canRun("Becky", "test_job"), false);
});

test("Woody keeps the old Facebook folder, Becky gets her own", () => {
  assert.equal(profileDirFor("Woody", "/h"), path.join("/h", "MIB", "facebook-profile"));
  assert.equal(profileDirFor("Becky", "/h"), path.join("/h", "MIB", "facebook-profile-becky"));
  assert.equal(profileDirFor("Patty", "/h"), path.join("/h", "MIB", "facebook-profile-patty"));
});

test("Woody takes over the old MIB Desktop row, so his old jobs still belong to him", () => {
  const rows = [{ id: "a", worker_name: "MIB Desktop" }];
  assert.equal(pickWorkerRow(rows, "Woody").id, "a");
  assert.equal(pickWorkerRow(rows, "Becky"), null);
  assert.equal(pickWorkerRow([{ id: "a", worker_name: "MIB Desktop" }, { id: "b", worker_name: "Woody" }], "Woody").id, "b");
  assert.equal(pickWorkerRow([], "Woody"), null);
});

test("started with no name, one app runs Woody and Becky; with a name, only that worker", () => {
  assert.deepEqual(workerNamesFrom([], {}), ["Woody", "Becky"]);
  assert.deepEqual(workerNamesFrom(["node", "w.mjs"], {}), ["Woody", "Becky"]);
  assert.deepEqual(workerNamesFrom(["--name", "Becky"], {}), ["Becky"]);
  assert.deepEqual(workerNamesFrom([], { MIB_WORKER_NAME: "Woody" }), ["Woody"]);
  assert.equal(hasExplicitName(["--name"], {}), false);
  assert.equal(hasExplicitName([], { MIB_WORKER_NAME: "  " }), false);
});

test("Patty takes only page jobs, and nobody else ever takes them", () => {
  for (const type of ["facebook_page_group_post", "facebook_page_delete_post", "facebook_page_post"]) {
    assert.equal(canRun("Patty", type), true);
    for (const other of ["Woody", "Becky", "MIB Desktop"]) assert.equal(canRun(other, type), false);
  }
  for (const type of ["facebook_group_post", "facebook_delete_post", "iproperty_create_listing", "google_business_post", "listing_intake", "test_job"]) {
    assert.equal(canRun("Patty", type), false);
  }
});

test("Patty starts with the others only after she has been set up", () => {
  assert.deepEqual(workerNamesFrom([], {}, { pageReady: true }), ["Woody", "Becky", "Patty"]);
  assert.deepEqual(workerNamesFrom([], {}, { pageReady: false }), ["Woody", "Becky"]);
  assert.deepEqual(workerNamesFrom(["--name", "Woody"], {}, { pageReady: true }), ["Woody"]);
});
