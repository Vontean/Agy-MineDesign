#!/usr/bin/env bash
set -euo pipefail

# Antigravity 桌面端启动 MCP 子进程时可能不继承 nvm/volta PATH，
# 按优先级定位可用的 Node.js (>=20)，再启动代理入口。
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${MINEDESIGN_HOME:-${HOME}/.minedesign}"
MCP_JSON="${DATA_DIR}/marketplace/plugins/minedesign/.mcp.json"

is_good_node() {
  local bin="$1"
  [[ -n "$bin" && -x "$bin" ]] || return 1
  local major
  major="$("$bin" -p 'parseInt(process.versions.node.split(".")[0], 10)' 2>/dev/null || echo 0)"
  [[ "$major" -ge 20 ]]
}

NODE_BIN=""

# 1. 显式覆盖
if [[ -n "${MINEDESIGN_NODE:-}" ]] && is_good_node "${MINEDESIGN_NODE}"; then
  NODE_BIN="${MINEDESIGN_NODE}"
fi

# 2. 当前 PATH
if [[ -z "$NODE_BIN" ]]; then
  if candidate="$(command -v node 2>/dev/null || true)" && is_good_node "$candidate"; then
    NODE_BIN="$candidate"
  fi
fi

# 3. MineDesign 自己记录的 node 路径（.mcp.json 中的 command）
if [[ -z "$NODE_BIN" && -f "$MCP_JSON" ]]; then
  candidate="$(sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$MCP_JSON" | head -n 1 || true)"
  if is_good_node "$candidate"; then
    NODE_BIN="$candidate"
  fi
fi

# 4. 常见安装路径（nvm / homebrew / volta / usr/local）
if [[ -z "$NODE_BIN" ]]; then
  for candidate in \
    /opt/homebrew/bin/node \
    /usr/local/bin/node \
    "${HOME}/.volta/bin/node" \
    $(ls -dr "${HOME}/.nvm/versions/node"/v*/bin/node 2>/dev/null || true); do
    if is_good_node "$candidate"; then
      NODE_BIN="$candidate"
      break
    fi
  done
fi

if [[ -z "$NODE_BIN" ]]; then
  echo "[agy-minedesign] 未找到 Node.js >= 20，请安装 Node.js 或设置 MINEDESIGN_NODE。" >&2
  exit 1
fi

exec "$NODE_BIN" "${SCRIPT_DIR}/mdn-mcp.mjs" "$@"
