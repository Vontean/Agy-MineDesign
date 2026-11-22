#!/usr/bin/env node
/**
 * Antigravity 拉起的 stdio MCP 入口。
 *
 * 1. 运行期解析本机已安装的 MineDesign（src/install.js，不写死用户路径）；
 * 2. 拉起 `mdn mcp` 子进程并双向转发 JSON-RPC；
 * 3. 按需拉起伴生应用回环反代（src/companion-proxy.js），供原生 MCP App 外壳通过 `frameDomains` 嵌入，
 *    兼得「完整画板渲染」与「Send to chat 直通当前对话」。
 */

import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { resolveInstall } from '../src/install.js'
import { createCompanionProxy } from '../src/companion-proxy.js'
import { createProxy } from '../src/proxy.js'

const PREFIX = '[agy-minedesign]'

/** @param {string} reason - 一行失败原因。 @returns {never} */
function fail(reason) {
  process.stderr.write(`${PREFIX} ${reason}\n`)
  process.exit(1)
}

const resolved = resolveInstall()
if (!resolved.ok) fail(resolved.reason)
const { install } = resolved

const env = { ...process.env, ...(install.launch.env ?? {}) }
const child = spawn(install.launch.command, install.launch.args, {
  stdio: ['pipe', 'pipe', 'inherit'],
  env,
})
child.on('error', (error) => fail(`无法启动 MineDesign MCP (${install.cli}): ${error.message}`))

const companionProxy = createCompanionProxy({
  launch: install.launch,
  cli: install.cli,
  workspace: install.workspace,
})

const proxy = createProxy({
  toClient: (line) => process.stdout.write(`${line}\n`),
  toServer: (line) => child.stdin.write(`${line}\n`),
  companionProxy,
})

createInterface({ input: process.stdin, crlfDelay: Infinity })
  .on('line', proxy.fromClient)
  .on('close', () => {
    child.stdin.end()
  })

createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', proxy.fromServer)

const shutdown = () => {
  companionProxy.dispose()
  try {
    child.kill('SIGTERM')
  } catch {
    /* 已退出 */
  }
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    shutdown()
    process.exit(0)
  })
}

child.on('exit', async (code) => {
  await proxy.idle()
  companionProxy.dispose()
  process.exit(code ?? 1)
})
