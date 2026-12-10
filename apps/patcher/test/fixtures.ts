const encoder = new TextEncoder()

export const sha256 = (bytes: Uint8Array) =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

interface Directory {
  files: Record<string, Directory | FileNode>
}

interface FileNode {
  readonly size: number
  readonly offset: string
  readonly unpacked?: boolean
  readonly integrity: {
    readonly algorithm: "SHA256"
    readonly hash: string
    readonly blockSize: number
    readonly blocks: ReadonlyArray<string>
  }
}

const directoryAt = (root: Directory, segments: ReadonlyArray<string>) => {
  let node = root
  for (const segment of segments) {
    const next = node.files[segment] ?? { files: {} }
    if (!("files" in next)) throw new Error(`${segment} is a file`)
    node.files[segment] = next
    node = next
  }
  return node
}

/**
 * Builds a real ASAR archive (format and integrity as written by @electron/asar), independently
 * of the code under test. Paths ending with "!" are marked unpacked.
 */
export const makeAsar = (files: Readonly<Record<string, string>>, blockSize = 4 * 1024 * 1024) => {
  const header: Directory = { files: {} }
  const chunks: Array<Uint8Array> = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const unpacked = name.endsWith("!")
    const segments = name.replace(/!$/u, "").split("/")
    const bytes = encoder.encode(text)
    const blocks: Array<string> = []
    for (let at = 0; at < bytes.length; at += blockSize)
      blocks.push(sha256(bytes.subarray(at, at + blockSize)))
    const integrity = { algorithm: "SHA256", hash: sha256(bytes), blockSize, blocks } as const
    directoryAt(header, segments.slice(0, -1)).files[segments.at(-1) ?? ""] = {
      size: bytes.length,
      offset: String(offset),
      ...(unpacked ? { unpacked } : {}),
      integrity,
    }
    offset += bytes.length
    chunks.push(bytes)
  }
  const headerString = JSON.stringify(header)
  const headerBytes = encoder.encode(headerString)
  const padding = (4 - (headerBytes.length % 4)) % 4
  const prefix = new DataView(new ArrayBuffer(16))
  prefix.setUint32(0, 4, true)
  prefix.setUint32(4, 8 + headerBytes.length + padding, true)
  prefix.setUint32(8, 4 + headerBytes.length + padding, true)
  prefix.setUint32(12, headerBytes.length, true)
  const parts = [new Uint8Array(prefix.buffer), headerBytes, new Uint8Array(padding), ...chunks]
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  parts.reduce((at, part) => {
    bytes.set(part, at)
    return at + part.length
  }, 0)
  return { bytes, headerHash: sha256(headerBytes) }
}

/** Executable stand-in embedding the integrity resource of ChatGPT.exe. */
export const makeExe = (...hashes: ReadonlyArray<string>) =>
  encoder.encode(
    [
      "MZ\u0000\u0000 fake executable",
      JSON.stringify(
        hashes.map((value) => ({ file: "resources\\app.asar", alg: "SHA256", value })),
      ),
      "trailer",
    ].join("\u0000"),
  )
