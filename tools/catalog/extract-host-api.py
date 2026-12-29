#!/usr/bin/env python3
"""从 DSH 桌面端 app.asar 里抽出**官方生成的宿主 API 目录**。

为什么要它：判定「插件调用的服务/方法在不在」需要一个权威的宿主侧清单。
官方从 0.2.3-alpha.3 起将宿主目录从 dsh-tool-cordis 移至 dsh-cordis-host-runner
（0.2.0-rc.2 共 91 个宿主服务），直接读它比"起一个宿主去 dump"快得多，
也不需要动用户的环境。

用法:
  tools/catalog/extract-host-api.py [app.asar 路径] [输出 json 路径]
默认读 /Applications/DeepSeek Harness.app/Contents/Resources/app.asar，
默认按归档内版本写到 rules/dsh-api-catalog-<version>.json；旧0.2.0-rc.2仍写旧文件，避免新版覆盖旧基准。
"""
import json, re, struct, sys, os, pathlib, hashlib

ASAR = sys.argv[1] if len(sys.argv) > 1 else "/Applications/DeepSeek Harness.app/Contents/Resources/app.asar"
OUT = sys.argv[2] if len(sys.argv) > 2 else None
HOST_TARGET = "dsh/node_modules/@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js"
RUNNER_TARGET = "dsh/node_modules/@deepseek-ai/dsh-cordis-host-runner/lib/types/api-catalog.js"
BOOT_TARGET = "dsh/node_modules/@deepseek-ai/dsh-app-boot/package.json"
CLIENT_TARGET = "dsh/node_modules/@deepseek-ai/dsh-cordis-client-runner/lib/client.js"


def host_target(version):
    if version is None:
        return HOST_TARGET  # Versionless legacy fixture, explicit output only.
    match = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?", version)
    if not match:
        raise ValueError("Invalid DSH version")
    core = tuple(map(int, match.groups()[:3]))
    if core == (0, 2, 3):
        pre = match[4]
        if pre and not re.fullmatch(r"alpha\.\d+|(?:beta|rc)\.\d+", pre):
            raise ValueError("Unreviewed 0.2.3 layout")
        if pre and pre.startswith("alpha.") and int(pre.split(".")[1]) < 3:
            return HOST_TARGET
    return RUNNER_TARGET if core >= (0, 2, 3) else HOST_TARGET


def read_asar_entry(asar, logical_path):
    """asar 归档：8 字节 pickle 头 + JSON 目录 + 数据区。按逻辑路径取一个文件。"""
    with open(asar, "rb") as f:
        head = f.read(16)
        if len(head) != 16:
            raise ValueError("Truncated ASAR header")
        # 实测布局（Electron asar）：
        #   [0:4]  = 4（pickle 头长度）
        #   [4:8]  = headerSize（4 字节对齐后的长度）
        #   [8:12] = header pickle payload 长度（headerSize - 4）
        #   [12:16]= JSON 实际长度
        #   [16:]  = JSON，其后是数据区
        json_size = struct.unpack("<I", head[12:16])[0]
        header_size = struct.unpack("<I", head[4:8])[0]
        if (struct.unpack("<I", head[:4])[0] != 4 or header_size < 8
                or header_size > 8 * 1024 * 1024 or json_size > header_size - 8):
            raise ValueError("Invalid ASAR header lengths")
        f.seek(16)
        header = json.loads(f.read(json_size).decode("utf-8"))
        store_offset = 8 + header_size
        node = header
        for part in logical_path.split("/"):
            node = node["files"][part]
        if node.get("unpacked") or "link" in node:
            raise ValueError("Only packed regular ASAR entries are supported")
        offset, size = int(node["offset"]), int(node["size"])
        if offset < 0 or not 0 <= size <= 8 * 1024 * 1024 or store_offset + offset + size > os.fstat(f.fileno()).st_size:
            raise ValueError("ASAR entry outside archive bounds")
        f.seek(store_offset + offset)
        data = f.read(size)
        if len(data) != size:
            raise ValueError("Truncated ASAR entry")
        integrity = node.get("integrity", {})
        if integrity.get("algorithm") == "SHA256" and hashlib.sha256(data).hexdigest() != integrity.get("hash"):
            raise ValueError("ASAR entry SHA256 mismatch")
        return data


def method_names(seg):
    """抽「服务名 → 方法名」。

    对条目的前缀要求放宽（单/双引号都认、逗号可有可无），因为宿主侧与客户端侧
    是两份不同的生成器产物，形状不完全一致。边界取下一个同级条目的起点。
    """
    marks = [(m.start(), m.group(1))
             for m in re.finditer(r"key:\s*['\"`]([A-Za-z][\w.]*(?::[\w.]+)*)['\"`]", seg)]
    svcs = {}
    for idx, (pos, key) in enumerate(marks):
        end = marks[idx + 1][0] if idx + 1 < len(marks) else len(seg)
        body = seg[pos:end]
        names = []
        # Generated JS/TS string literals can contain quoted decorator arguments.
        # Keep escaped quotes inside the literal instead of ending at @Remote('…').
        for literal in re.finditer(r"signature:\s*(['\"`])((?:\\.|(?!\1)[^\\])*)\1", body):
            sig = re.sub(r"\\(['\"\\])", lambda m: m.group(1), literal.group(2))
            # The generator flattens newlines. Strip only a recognized lint
            # directive before an async declaration, never arbitrary prose.
            if sig.startswith("@Remote "):
                sig = re.sub(r"^@Remote\s+/\*.*?\*/\s*", "@Remote ", sig)
                sig = re.sub(r"^@Remote\s+//\s*oxlint-disable-next-line typescript/require-await -- [^()]*?\s+(?=async\s+[\w$]+\s*[<(])", "@Remote ", sig)
            mm = re.match(r"\s*(?:(?:@\w+(?:\([^)]*\))?|abstract|async\*?|public|protected|private|static|override|readonly)\s+)*\*?\s*([A-Za-z_$][\w$]*)\s*\??\s*(?:\(|<)", sig)
            if mm:
                names.append(mm.group(1))
        svcs[key] = sorted(set(names))
    return svcs


def bracket_slice(text, start):
    """从 start 处的 '[' 开始做括号配平，返回整段数组文本。"""
    i = text.index('[', start)
    depth = 0
    j = i
    while j < len(text):
        if text[j] == '[':
            depth += 1
        elif text[j] == ']':
            depth -= 1
            if depth == 0:
                return text[i:j + 1]
        j += 1
    return text[i:]


def main():
    try:
        version = json.loads(read_asar_entry(ASAR, BOOT_TARGET))["version"]
    except KeyError:
        version = None
    source = host_target(version)
    host_bytes = read_asar_entry(ASAR, source)
    host_src = host_bytes.decode("utf-8")
    i = host_src.index("export const SERVICE_API")
    host = method_names(host_src[i:host_src.index("export const EVENT_API")])

    # 客户端目录形状不同（const SERVICE_API = [ ... ]），用括号配平取整段
    client_bytes = read_asar_entry(ASAR, CLIENT_TARGET)
    client_src = client_bytes.decode("utf-8")
    m = re.search(r"SERVICE_API\s*[:=]\s*\[", client_src)
    client = method_names(bracket_slice(client_src, m.end() - 1)) if m else {}

    if len(host) < 50 or len(client) < 3:
        print(f"✗ 解析结果异常：宿主 {len(host)} 个、客户端 {len(client)} 个 —— 解析规则可能已随版本失效",
              file=sys.stderr)
        sys.exit(1)

    if OUT is None and (not isinstance(version, str) or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?", version)):
        raise ValueError("Unknown DSH version: provide an explicit output path")
    target = OUT or ("rules/dsh-api-catalog.json" if version == "0.2.0-rc.2" else f"rules/dsh-api-catalog-{version}.json")
    out = {
        "_note": "从 DSH 桌面端 app.asar 内**官方生成**的 API 目录解析出的服务与方法清单。"
                 "host = Node 宿主侧；client = 浏览器客户端侧。它随 DSH 版本变化 —— 换版本后必须重新生成。"
                 "目录不等于运行时 API 面。这里只收录可识别的可调用方法签名；"
                 "属性类型、动态扩展和实际服务提供仍可能未覆盖。方法级判定优先使用合格运行时观测，"
                 "目录缺项不能直接证明方法不存在。",
        "_source": {"host": source, "client": CLIENT_TARGET},
        "_asar": ASAR,
        "_dshVersion": version,
        "_sourceSha256": {"host": hashlib.sha256(host_bytes).hexdigest(), "client": hashlib.sha256(client_bytes).hexdigest()},
        "host": {k: {"methods": v} for k, v in sorted(host.items())},
        "client": {k: {"methods": v} for k, v in sorted(client.items())},
    }
    pathlib.Path(target).write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"✓ 宿主 {len(host)} 个服务 / {sum(len(v) for v in host.values())} 个方法；"
          f"客户端 {len(client)} 个服务 / {sum(len(v) for v in client.values())} 个方法 → {target}")


main()
