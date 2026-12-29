import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const ARCHIVED_FOR = MINUTE;
const STARTS_WITHIN = 5 * MINUTE;
const ARCHIVES_WITHIN = 10 * MINUTE;
const ANSWERS_WITHIN = 10 * SECOND;
const ARCHIVED_RECORD = /^record\(\w+, "([^"]+)"\) \{\s*info\(archive, "(?:yes|(pva:\/\/[^"]+))"\)/gm;
const PROTOCOL = /^pva:\/\//;

const folder = fileURLToPath(new URL("../e2e/realArchiver/", import.meta.url));
const port = process.env.E2E_ARCHIVER_PORT || "23171";
const archiver = `http://127.0.0.1:${port}`;

const isInstalled = (command) => spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;

const engine = process.env.CONTAINER_ENGINE || ["docker", "podman"].find(isInstalled);

const compose = (...parameters) => {
  const { status, error } = spawnSync(engine, ["compose", "--file", `${folder}compose.yaml`, ...parameters], {
    stdio: "inherit",
  });
  if (error !== undefined || status !== 0) {
    throw new Error(`${engine} compose ${parameters.join(" ")} failed${error ? `, ${error.message}` : ""}`);
  }
};

const PROJECT_LABEL = "label=com.docker.compose.project=archiver-viewer-real-archiver";

const leftovers = (...listing) => {
  const { stdout, status } = spawnSync(engine, [...listing, "--quiet", "--filter", PROJECT_LABEL], {
    encoding: "utf8",
  });
  if (status !== 0) {
    throw new Error(`${engine} ${listing.join(" ")} failed`);
  }
  return stdout.split("\n").filter(Boolean);
};

const stop = () => {
  if (leftovers("ps", "--filter", "status=paused").length > 0) {
    compose("unpause");
  }
  compose("down", "--volumes");
  // podman-compose also reports success when it could not remove a container.
  const left = [...leftovers("ps", "--all"), ...leftovers("volume", "ls")];
  if (left.length > 0) {
    throw new Error(`Not removed: ${left.join(", ")}`);
  }
};

const ask = async (path, options = {}) => {
  const response = await fetch(`${archiver}${path}`, { signal: AbortSignal.timeout(ANSWERS_WITHIN), ...options });
  if (!response.ok) {
    throw new Error(`${path} answered with status ${response.status}`);
  }
  return response;
};

const waitUntil = async (what, milliseconds, findMissing) => {
  const deadline = Date.now() + milliseconds;
  let reported = "";
  for (;;) {
    const missing = await findMissing().catch(({ message }) => message);
    if (missing === "") {
      console.log(what);
      return;
    }
    if (missing !== reported) {
      console.log(`Waiting: ${missing}`);
      reported = missing;
    }
    if (Date.now() > deadline) {
      throw new Error(`Not within ${milliseconds / MINUTE} minutes: ${what}. Still waiting: ${missing}`);
    }
    await sleep(2 * SECOND);
  }
};

const archive = (addresses) =>
  ask("/mgmt/bpl/archivePV", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(addresses.map((pv) => ({ pv, samplingmethod: "MONITOR", samplingperiod: "0.1" }))),
  });

const describeStatuses = async (names) => {
  const response = await ask(`/mgmt/bpl/getPVStatus?${new URLSearchParams({ pv: names.join(",") })}`);
  const waiting = (await response.json()).filter(({ status }) => status !== "Being archived");
  const [first] = waiting;
  return first === undefined
    ? ""
    : `${waiting.length} of ${names.length} PVs are not archived, ${first.pvName} is "${first.status}"`;
};

const describeNamesWithoutSamples = async (names) => {
  const time = Date.now() - ARCHIVED_FOR;
  const [from, to] = [new Date(time - SECOND).toJSON(), new Date(time).toJSON()];
  const texts = await Promise.all(
    names.map(async (pv) => (await ask(`/retrieval/data/getData.json?${new URLSearchParams({ pv, from, to })}`)).text())
  );
  const without = names.filter((_, index) => !texts[index].includes('"secs"'));
  return without.length === 0 ? "" : `a minute of samples of ${without.join(", ")}`;
};

const start = async () => {
  const database = readFileSync(`${folder}ioc/fake.db`, "utf8");
  const addresses = [...database.matchAll(ARCHIVED_RECORD)].map(([, record, address = record]) => address);
  const names = addresses.map((address) => address.replace(PROTOCOL, ""));
  compose("up", "--detach", "--build");
  await waitUntil("The archiver answers", STARTS_WITHIN, async () => {
    await ask("/mgmt/bpl/getApplianceInfo");
    return "";
  });
  await archive(addresses);
  await waitUntil(`${names.length} PVs are archived`, ARCHIVES_WITHIN, () => describeStatuses(names));
  await waitUntil("Every PV has a minute of samples", ARCHIVES_WITHIN, () => describeNamesWithoutSamples(names));
  console.log(`The archiver is ready at ${archiver}`);
};

const commands = {
  start,
  stop,
  pause: () => compose("pause", "archiver"),
  resume: () => compose("unpause", "archiver"),
};

const command = commands[process.argv[2]];
if (command === undefined || engine === undefined) {
  console.error(
    command === undefined
      ? `usage: node scripts/real-archiver.mjs ${Object.keys(commands).join("|")}`
      : "docker or podman is required"
  );
  process.exit(command === undefined ? 64 : 69);
}

try {
  await command();
} catch ({ message }) {
  console.error(message);
  process.exit(1);
}
