import assert from 'node:assert/strict';

const gatewayUrl = process.env.GATEWAY_URL ?? 'http://127.0.0.1:3000';
const nacosUrl = process.env.NACOS_URL ?? 'http://127.0.0.1:8848';
const dataId = 'api-gateway.json';
const group = 'DEFAULT_GROUP';
const initialConfig = {
  message: 'hello from nacos',
  requestTimeoutMs: 3000,
};
const updatedConfig = {
  message: 'changed without restart',
  requestTimeoutMs: 5000,
};

async function getJson(url) {
  const response = await fetch(url);
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!response.ok) {
    throw new Error(`GET ${url} failed (${response.status}): ${text}`);
  }
  return body;
}

async function publishConfig(config) {
  await waitFor(async () => {
    const response = await fetch(`${nacosUrl}/nacos/v1/cs/configs`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        dataId,
        group,
        content: JSON.stringify(config),
      }),
    });
    const text = await response.text();
    if (!response.ok || text.trim() !== 'true') {
      throw new Error(`Publish config failed (${response.status}): ${text}`);
    }
    return true;
  }, `publish config ${dataId}`);
}

async function waitFor(check, description, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}`,
  );
}

async function waitForConfig(expected) {
  return waitFor(async () => {
    const actual = await getJson(`${gatewayUrl}/config/demo`);
    return actual.message === expected.message &&
      actual.requestTimeoutMs === expected.requestTimeoutMs
      ? actual
      : undefined;
  }, `config ${JSON.stringify(expected)}`);
}

async function main() {
  if (process.argv.includes('--prepare')) {
    await publishConfig(initialConfig);
    console.log('[ok] Initial Nacos configuration published');
    return;
  }

  try {
    const config = await waitForConfig(initialConfig);
    assert.deepEqual(config, initialConfig);
    console.log('[ok] Initial config read');

    const user = await waitFor(
      () => getJson(`${gatewayUrl}/users/1`),
      'HTTP gateway to TCP user-service',
    );
    assert.equal(user.id, 1);
    assert.equal(user.name, 'Ada');
    assert.match(user.servedBy, /^user-service:/);
    console.log(`[ok] HTTP gateway -> TCP user-service (${user.servedBy})`);

    const instances = await waitFor(async () => {
      const result = await getJson(
        `${nacosUrl}/nacos/v1/ns/instance/list?serviceName=user-service`,
      );
      return Array.isArray(result.hosts) &&
        result.hosts.some(
          (instance) => instance.healthy && instance.enabled && Number(instance.port) === 4001,
        )
        ? result
        : undefined;
    }, 'healthy user-service instance in Nacos');
    assert.ok(Array.isArray(instances.hosts));
    assert.ok(
      instances.hosts.some(
        (instance) => instance.healthy && instance.enabled && Number(instance.port) === 4001,
      ),
    );
    console.log('[ok] Healthy user-service instance found in Nacos');

    await publishConfig(updatedConfig);
    await waitForConfig(updatedConfig);
    console.log('[ok] Nacos config subscription updated without gateway restart');

    const secondUser = await getJson(`${gatewayUrl}/users/2`);
    assert.equal(secondUser.id, 2);
    console.log('[ok] TCP call still works with updated timeout config');
  } finally {
    await publishConfig(initialConfig);
    await waitForConfig(initialConfig);
    console.log('[ok] Initial config restored');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
