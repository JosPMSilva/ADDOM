import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import net from 'node:net'
import http from 'node:http'

import { fetchPage } from '../../src/main/tools/web-fetch-tool.mjs'
import { DEFAULT_MAX_RESPONSE_BODY_BYTES, classifyIpAccess, fetchTextWithSafeRedirects } from '../../src/main/utils/ssrf-guard.mjs'

function withPatchedNetwork({ lookup, fetchImpl }, run) {
  const originalLookup = dns.lookup
  const originalFetch = global.fetch
  dns.lookup = lookup
  global.fetch = fetchImpl
  return Promise.resolve()
    .then(run)
    .finally(() => {
      dns.lookup = originalLookup
      global.fetch = originalFetch
    })
}

test('fetchPage blocks redirect chains that resolve to private addresses', async () => {
  let fetchCalls = 0
  await withPatchedNetwork({
    lookup: async (hostname) => {
      if (hostname === 'safe.example') return [{ address: '93.184.216.34', family: 4 }]
      if (hostname === 'bad.internal') return [{ address: '127.0.0.1', family: 4 }]
      throw new Error(`Unexpected hostname: ${hostname}`)
    },
    fetchImpl: async (url, options = {}) => {
      fetchCalls += 1
      assert.equal(String(url), 'http://safe.example/start')
      assert.equal(options.headers?.Host, undefined)
      assert.ok(options.dispatcher)
      return new Response('', {
        status: 302,
        headers: { location: 'http://bad.internal/private' },
      })
    },
  }, async () => {
    await assert.rejects(
      () => fetchPage('', { url: 'http://safe.example/start', reason: 'test redirect safety' }, { webFetchRequesterKey: 'redirect-private-hop' }),
      /Blocked:/,
    )
    assert.equal(fetchCalls, 1)
  })
})

test('fetchPage follows a site\'s own www redirect and returns final URL details', async () => {
  let fetchCalls = 0
  await withPatchedNetwork({
    lookup: async (hostname) => {
      if (hostname === 'safe.example' || hostname === 'www.safe.example') return [{ address: '93.184.216.34', family: 4 }]
      throw new Error(`Unexpected hostname: ${hostname}`)
    },
    fetchImpl: async (url, options = {}) => {
      fetchCalls += 1
      const target = String(url)
      assert.equal(options.headers?.Host, undefined)
      assert.ok(options.dispatcher)
      if (target === 'http://safe.example/start') return new Response('', { status: 302, headers: { location: 'http://www.safe.example/final' } })
      if (target === 'http://www.safe.example/final') {
        return new Response('hello from final page', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } })
      }
      throw new Error(`Unexpected URL: ${target}`)
    },
  }, async () => {
    const output = await fetchPage('', { url: 'http://safe.example/start', reason: 'follow redirect' }, { webFetchRequesterKey: 'redirect-follow-final' })
    assert.match(output, /URL: http:\/\/www\.safe\.example\/final/)
    assert.match(output, /Redirects followed: 1/)
    assert.match(output, /hello from final page/)
    assert.equal(fetchCalls, 2)
  })
})

// An approval, or a turn's grant for one site, covers the address asked for; a redirect to
// another site is named for its own fetch, which is checked on its own.
test('fetchPage stops at a redirect to another site and names it', async () => {
  let fetchCalls = 0
  await withPatchedNetwork({
    lookup: async (hostname) => {
      if (hostname === 'safe.example') return [{ address: '93.184.216.34', family: 4 }]
      if (hostname === 'other.example') return [{ address: '93.184.216.35', family: 4 }]
      throw new Error(`Unexpected hostname: ${hostname}`)
    },
    fetchImpl: async (url) => {
      fetchCalls += 1
      assert.equal(String(url), 'http://safe.example/start')
      return new Response('', { status: 302, headers: { location: 'https://other.example/final' } })
    },
  }, async () => {
    const output = await fetchPage('', { url: 'http://safe.example/start', reason: 'cross-site redirect' }, { webFetchRequesterKey: 'redirect-cross-site' })
    assert.match(output, /The page redirects to another site: https:\/\/other\.example\/final/)
    assert.equal(fetchCalls, 1, 'the other site is not requested')
  })
})

test('fetchPage blocks direct loopback literals before issuing fetch', async () => {
  let fetchCalled = false
  await withPatchedNetwork({
    lookup: async () => {
      throw new Error('dns lookup should not run for loopback literals')
    },
    fetchImpl: async () => {
      fetchCalled = true
      return new Response('unexpected', { status: 200, headers: { 'content-type': 'text/plain' } })
    },
  }, async () => {
    await assert.rejects(
      () => fetchPage('', { url: 'http://127.0.0.1/local', reason: 'should block' }, { webFetchRequesterKey: 'direct-loopback-block' }),
      /Blocked:/,
    )
    assert.equal(fetchCalled, false)
  })
})

test('fetchPage blocks additional private, metadata, and IPv6 literal targets before issuing fetch', async () => {
  const blockedUrls = [
    'http://[::ffff:127.0.0.1]/mapped-loopback',
    'http://[::ffff:0:127.0.0.1]/translated-loopback',
    'http://[0:0:0:0:0:0:0:1]/expanded-loopback',
    'http://10.0.0.1/private-a',
    'http://172.16.0.1/private-b',
    'http://192.168.1.1/private-c',
    'http://169.254.169.254/aws-metadata',
    'http://100.100.100.200/alibaba-metadata',
    'http://[fd00::1]/ula',
  ]

  for (const url of blockedUrls) {
    let fetchCalled = false
    await withPatchedNetwork({
      lookup: async () => {
        throw new Error(`dns lookup should not run for blocked literal: ${url}`)
      },
      fetchImpl: async () => {
        fetchCalled = true
        return new Response('unexpected', { status: 200, headers: { 'content-type': 'text/plain' } })
      },
    }, async () => {
      await assert.rejects(
        () => fetchPage('', { url, reason: 'should block literal private address' }, { webFetchRequesterKey: `blocked-${url}` }),
        /Blocked:/,
      )
      assert.equal(fetchCalled, false, `fetch should not run for ${url}`)
    })
  }
})

test('fetchPage pins the validated IP used for the actual request to avoid DNS rebinding', async () => {
  let lookupCalls = 0
  await withPatchedNetwork({
    lookup: async (hostname) => {
      lookupCalls += 1
      if (hostname === 'safe.example') {
        return lookupCalls === 1
          ? [{ address: '93.184.216.34', family: 4 }]
          : [{ address: '127.0.0.1', family: 4 }]
      }
      throw new Error(`Unexpected hostname: ${hostname}`)
    },
    fetchImpl: async (url, options = {}) => {
      assert.equal(String(url), 'http://safe.example/pinned')
      assert.equal(options.headers?.Host, undefined)
      assert.ok(options.dispatcher)
      return new Response('pinned response', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    },
  }, async () => {
    const output = await fetchPage('', { url: 'http://safe.example/pinned', reason: 'pin rebinding target' }, { webFetchRequesterKey: 'dns-rebinding-pin' })
    assert.match(output, /pinned response/)
    assert.equal(lookupCalls, 1)
  })
})

test('actual fetch preserves a virtual host while its connector uses only the validated address', async () => {
  const requestedHosts = []
  const connectedAddresses = []
  let lookupCalls = 0
  const server = http.createServer((request, response) => {
    requestedHosts.push(request.headers.host)
    if (request.headers.host === `safe.example:${server.address().port}`) response.end('correct virtual host')
    else { response.writeHead(301, { location: `http://safe.example:${server.address().port}/page` }); response.end() }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const originalLookup = dns.lookup
  const originalConnect = net.connect
  dns.lookup = async () => {
    lookupCalls += 1
    return [{ address: lookupCalls === 1 ? '93.184.216.34' : '127.0.0.1', family: 4 }]
  }
  // Route the fake public address to a local fixture after recording the pinned
  // lookup. The real fetch/Undici HTTP machinery still chooses Host from the URL.
  net.connect = (options, ...rest) => {
    assert.equal(options.host, 'safe.example')
    assert.equal(typeof options.lookup, 'function')
    return originalConnect({ ...options, lookup: (host, lookupOptions, callback) => {
      options.lookup(host, lookupOptions, (error, address, family) => {
        if (error) return callback(error)
        connectedAddresses.push(...(Array.isArray(address) ? address.map((row) => row.address) : [address]))
        if (lookupOptions?.all) callback(null, [{ address: '127.0.0.1', family: 4 }])
        else callback(null, '127.0.0.1', family || 4)
      })
    } }, ...rest)
  }
  try {
    const result = await fetchTextWithSafeRedirects(`http://safe.example:${server.address().port}/page`)
    assert.equal(result.bodyText, 'correct virtual host')
    assert.equal(result.redirectCount, 0)
    assert.deepEqual(connectedAddresses, ['93.184.216.34'])
    assert.deepEqual(requestedHosts, [`safe.example:${server.address().port}`])
    assert.equal(lookupCalls, 1)
  } finally {
    dns.lookup = originalLookup
    net.connect = originalConnect
    await new Promise((resolve) => server.close(resolve))
  }
})

test('fetchPage truncates oversized response bodies before full allocation', async () => {
  const largeBody = 'a'.repeat(DEFAULT_MAX_RESPONSE_BODY_BYTES + 1024)
  await withPatchedNetwork({
    lookup: async (hostname) => {
      if (hostname === 'safe.example') return [{ address: '93.184.216.34', family: 4 }]
      throw new Error(`Unexpected hostname: ${hostname}`)
    },
    fetchImpl: async () => new Response(largeBody, {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    }),
  }, async () => {
    const output = await fetchPage('', { url: 'http://safe.example/large', reason: 'size limit' }, { webFetchRequesterKey: 'body-truncation-limit' })
    assert.match(output, /Response body truncated - exceeded 5242880 byte safety limit/i)
  })
})

test('web fetch offers no Brotli and refuses a Brotli-encoded page before decoding it', async () => {
  const zlib = await import('node:zlib')
  const acceptEncodings = []
  const server = http.createServer((request, response) => {
    acceptEncodings.push(request.headers['accept-encoding'])
    if (request.url === '/gzip') {
      response.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' })
      response.end(zlib.gzipSync('gzip page'))
    } else {
      // A hostile server sends Brotli whatever the request offered.
      response.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'br' })
      response.end(zlib.brotliCompressSync('brotli page'))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const originalLookup = dns.lookup
  const originalConnect = net.connect
  dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }]
  net.connect = (options, ...rest) => originalConnect({ ...options,
    lookup: (_host, lookupOptions, callback) => lookupOptions?.all
      ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4) }, ...rest)
  try {
    const base = `http://safe.example:${server.address().port}`
    assert.equal((await fetchTextWithSafeRedirects(`${base}/gzip`)).bodyText, 'gzip page')
    // Refused at the headers, so the Brotli body is never decoded or returned.
    await assert.rejects(fetchTextWithSafeRedirects(`${base}/br`), (error) => /Brotli/.test(error?.cause?.message || ''))
    assert.deepEqual(acceptEncodings, ['gzip, deflate', 'gzip, deflate'])
  } finally {
    dns.lookup = originalLookup
    net.connect = originalConnect
    await new Promise((resolve) => server.close(resolve))
  }
})

test('an IPv6 address that carries a private IPv4, any loopback spelling, multicast and broadcast are not public', () => {
  for (const ip of ['::127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:0001::1', '::0.0.0.1', '0:0:0:0:0:0:0:1']) assert.equal(classifyIpAccess(ip).class, 'private', ip)
  for (const ip of ['::169.254.169.254', '64:ff9b::169.254.169.254', '224.0.0.1', '255.255.255.255', 'ff02::1']) assert.equal(classifyIpAccess(ip).class, 'blocked', ip)
  for (const ip of ['8.8.8.8', '2001:4860:4860::8888', '64:ff9b::808:808', '2002:0808:0808::1']) assert.equal(classifyIpAccess(ip).class, 'public', ip)
})
