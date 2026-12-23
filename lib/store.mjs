// Storage abstraction.
// With KV_REST_API_URL + KV_REST_API_TOKEN (Vercel KV) or UPSTASH_REDIS_REST_*
// the bot is durable across cold starts. Without them it keeps everything in the
// warm function instance, which is enough for orders + admin alerts while a
// single instance stays alive; set the two env vars to make it permanent.
const REST_URL = (
  process.env.KV_REST_API_URL ||
  process.env.UPSTASH_REDIS_REST_URL ||
  ""
).replace(/\/+$/, "");
const REST_TOKEN =
  process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

export const durable = Boolean(REST_URL && REST_TOKEN);

const memory = {
  values: new Map(),
  lists: new Map(),
  sets: new Map(),
};

async function rest(command) {
  const res = await fetch(REST_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${REST_TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`kv ${command[0]} HTTP ${res.status}`);
  const data = await res.json();
  if (data?.error) throw new Error(`kv ${command[0]} ${data.error}`);
  return data?.result ?? null;
}

async function exec(command, fallback) {
  if (!durable) return fallback();
  try {
    return await rest(command);
  } catch (error) {
    console.error("store:", error?.message || error);
    return fallback();
  }
}

export async function getJSON(key) {
  const raw = await exec(["GET", key], () => memory.values.get(key) ?? null);
  if (raw == null) return null;
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function setJSON(key, value, ttlSeconds = 0) {
  const raw = JSON.stringify(value);
  memory.values.set(key, raw);
  const command = ["SET", key, raw];
  if (ttlSeconds > 0) command.push("EX", String(ttlSeconds));
  await exec(command, () => "OK");
  return value;
}

export async function push(key, value, keep = 200) {
  await exec(["LPUSH", key, String(value)], () => {
    const list = memory.lists.get(key) ?? [];
    list.unshift(String(value));
    memory.lists.set(key, list.slice(0, keep));
    return list.length;
  });
  if (durable) {
    await exec(["LTRIM", key, "0", String(Math.max(0, keep - 1))], () => 0);
  }
}

export async function remove(key, value) {
  await exec(["LREM", key, "1", String(value)], () => 0);
  const list = memory.lists.get(key);
  if (list) memory.lists.set(key, list.filter((item) => item !== String(value)));
}

export async function clear(key) {
  memory.values.delete(key);
  await exec(["DEL", key], () => "OK");
  return true;
}

export async function range(key, start = 0, stop = -1) {
  const result = await exec(["LRANGE", key, String(start), String(stop)], () => {
    const list = memory.lists.get(key) ?? [];
    const from = start < 0 ? Math.max(0, list.length + start) : start;
    const to = stop < 0 ? list.length + stop : stop;
    return list.slice(from, to + 1);
  });
  return Array.isArray(result) ? result.map(String) : [];
}

export async function addToSet(key, member) {
  await exec(["SADD", key, String(member)], () => {
    const set = memory.sets.get(key) ?? new Set();
    set.add(String(member));
    memory.sets.set(key, set);
    return set.size;
  });
}

export async function removeFromSet(key, member) {
  await exec(["SREM", key, String(member)], () => {
    const set = memory.sets.get(key);
    if (set) set.delete(String(member));
    return 1;
  });
}

export async function inSet(key, member) {
  const result = await exec(["SISMEMBER", key, String(member)], () =>
    (memory.sets.get(key) ?? new Set()).has(String(member)) ? 1 : 0,
  );
  return Number(result) === 1;
}

export async function members(key) {
  const result = await exec(["SMEMBERS", key], () =>
    Array.from(memory.sets.get(key) ?? []),
  );
  return Array.isArray(result) ? result.map(String) : [];
}

export async function incr(key, by = 1) {
  const result = await exec(["INCRBY", key, String(by)], () => {
    const counterKey = `__counter:${key}`;
    const next = Number.parseInt(memory.values.get(counterKey) ?? "0", 10) + by;
    memory.values.set(counterKey, String(next));
    return next;
  });
  return Number(result) || 0;
}

export async function counter(key) {
  const result = await exec(["GET", key], () =>
    memory.values.get(`__counter:${key}`) ?? "0",
  );
  return Number(result) || 0;
}

const seenThisInstance = new Set();

export async function trackUser(user) {
  if (!user?.id) return;
  const id = String(user.id);
  await addToSet("rd:users", id);
  if (seenThisInstance.has(id)) return;
  seenThisInstance.add(id);
  await setJSON(
    `rd:user:${id}`,
    {
      id,
      username: user.username || "",
      name: [user.first_name, user.last_name].filter(Boolean).join(" "),
      lastSeen: new Date().toISOString(),
    },
    60 * 60 * 24 * 180,
  );
}
