import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeProxyHost, proxyRulesFor } from '../../src/shared/proxy.ts'

test('normalizeProxyHost strips brackets from IPv6 literals', () => {
  assert.equal(normalizeProxyHost('[::1]'), '::1')
  assert.equal(normalizeProxyHost(' [2001:db8::1] '), '2001:db8::1')
  assert.equal(normalizeProxyHost('example.com'), 'example.com')
})

test('proxyRulesFor brackets IPv6 literals', () => {
  assert.equal(
    proxyRulesFor({ scheme: 'http', host: '::1', port: 8080 }),
    'http=[::1]:8080'
  )
  assert.equal(
    proxyRulesFor({ scheme: 'http', host: '[::1]', port: 8080 }),
    'http=[::1]:8080'
  )
  assert.equal(
    proxyRulesFor({ scheme: 'socks5', host: '2001:db8::1', port: 1080 }),
    'socks5=[2001:db8::1]:1080'
  )
  assert.equal(
    proxyRulesFor({ scheme: 'http', host: '2001:db8:0:0:0:0:0:1', port: 8080 }),
    'http=[2001:db8:0:0:0:0:0:1]:8080'
  )
})

test('proxyRulesFor keeps IPv4 and hostnames unbracketed', () => {
  assert.equal(
    proxyRulesFor({ scheme: 'https', host: '127.0.0.1', port: 3128 }),
    'https=127.0.0.1:3128'
  )
  assert.equal(
    proxyRulesFor({ scheme: 'http', host: 'proxy.example.com', port: 8080 }),
    'http=proxy.example.com:8080'
  )
})

test('proxyRulesFor returns empty for missing host', () => {
  assert.equal(proxyRulesFor({ scheme: 'http', host: '', port: 8080 }), '')
  assert.equal(proxyRulesFor({ scheme: 'http', host: '   ', port: 8080 }), '')
})
