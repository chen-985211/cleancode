import type { FileHandle } from 'node:fs/promises'
import { link } from 'node:fs/promises'
import { toNamespacedPath } from 'node:path'
import type { IKoffiLib } from 'koffi'

interface FileReplacement {
  copyAccess(
    source: FileHandle,
    destination: FileHandle,
    sourcePath: string,
    destinationPath: string
  ): Promise<void>
  accessSignature(file: FileHandle, path: string): Promise<string>
  // Returns the name which now holds the actual displaced file.
  exchange(target: string, replacement: string, backup: string): Promise<string>
}

function checked(condition: boolean): asserts condition {
  if (!condition) throw new Error('Could not preserve the workspace file during replacement.')
}

// Filesystem calls on network volumes can block. Run them on Koffi's worker pool.
function syscall(library: IKoffiLib, prototype: string) {
  const fn = library.func(prototype)
  return (...args: unknown[]) =>
    new Promise<number>((resolve, reject) => {
      fn.async(...args, (error: Error | null, result: number) => {
        if (error) reject(error)
        else resolve(Number(result))
      })
    })
}

function linuxAccess(lib: IKoffiLib) {
  const list = syscall(lib, 'intptr_t flistxattr(int, void *, size_t)')
  const get = syscall(lib, 'intptr_t fgetxattr(int, const char *, void *, size_t)')
  const set = syscall(lib, 'int fsetxattr(int, const char *, const void *, size_t, int)')
  const remove = syscall(lib, 'int fremovexattr(int, const char *)')
  async function attributes(fd: number) {
    const size = await list(fd, null, 0)
    checked(size >= 0 && size <= 65536)
    const names = Buffer.alloc(size)
    checked(!size || (await list(fd, names, size)) === size)
    const access = new Map<string, Buffer>()
    for (const name of names.toString().split('\0').filter(Boolean)) {
      // A capability or signature for the old executable must never authorize edited bytes.
      checked(!['security.capability', 'security.ima', 'security.evm'].includes(name))
      const length = await get(fd, name, null, 0)
      checked(length >= 0 && length <= 65536)
      const value = Buffer.alloc(length)
      checked((await get(fd, name, value, length)) === length)
      access.set(name, value)
    }
    return access
  }
  async function copyAccess(source: FileHandle, destination: FileHandle) {
    const original = await attributes(source.fd)
    const inherited = await attributes(destination.fd)
    for (const name of inherited.keys()) {
      if (!original.has(name)) checked((await remove(destination.fd, name)) === 0)
    }
    for (const [name, value] of original) {
      if (!inherited.get(name)?.equals(value))
        checked((await set(destination.fd, name, value, value.length, 0)) === 0)
    }
  }
  return {
    copyAccess,
    async accessSignature(file: FileHandle) {
      const values = await attributes(file.fd)
      return JSON.stringify(
        [...values.keys()].sort().map((key) => [key, values.get(key)!.toString('base64')])
      )
    }
  }
}

function macAccess(errno: () => number, lib: IKoffiLib) {
  const copy = syscall(lib, 'int fcopyfile(int, int, void *, unsigned int)')
  const get = lib.func('void *acl_get_fd_np(int, int)')
  const size = lib.func('intptr_t acl_size(void *)')
  const encode = lib.func('intptr_t acl_copy_ext(void *, void *, intptr_t)')
  const free = lib.func('int acl_free(void *)')
  return {
    async copyAccess(source: FileHandle, destination: FileHandle) {
      checked((await copy(source.fd, destination.fd, null, 7 /* COPYFILE_METADATA */)) === 0)
    },
    async accessSignature(file: FileHandle) {
      const acl = get(file.fd, 0x100 /* ACL_TYPE_EXTENDED */)
      if (!acl) {
        checked(errno() === 2 /* ENOENT: no extended ACL */)
        return ''
      }
      try {
        const length = Number(size(acl))
        checked(length > 0 && length <= 65536)
        const bytes = Buffer.alloc(length)
        checked(Number(encode(bytes, acl, length)) === length)
        return bytes.toString('base64')
      } finally {
        free(acl)
      }
    }
  }
}

async function windowsReplacement(): Promise<FileReplacement> {
  const { default: koffi } = await import('koffi')
  const security = koffi.load('advapi32.dll')
  const kernel = koffi.load('kernel32.dll')
  const read = syscall(
    security,
    'int __stdcall GetFileSecurityW(str16, uint32_t, void *, uint32_t, void *)'
  )
  const write = syscall(security, 'int __stdcall SetFileSecurityW(str16, uint32_t, const void *)')
  const toStringDescriptor = security.func(
    'int __stdcall ConvertSecurityDescriptorToStringSecurityDescriptorW(const void *, uint32_t, uint32_t, _Out_ void **, void *)'
  )
  const free = kernel.func('void * __stdcall LocalFree(void *)')
  const replace = syscall(
    kernel,
    'int __stdcall ReplaceFileW(str16, str16, str16, uint32_t, void *, void *)'
  )
  async function descriptor(path: string, field: number) {
    const needed = Buffer.alloc(4)
    await read(path, field, null, 0, needed)
    const length = needed.readUInt32LE()
    checked(length > 0)
    const buffer = Buffer.alloc(length)
    checked((await read(path, field, buffer, length, needed)) !== 0)
    return buffer
  }
  // Relative descriptors may arrange the same SIDs and ACL at different offsets.
  function signature(buffer: Buffer, fields: number): string {
    const pointer = [null]
    checked(toStringDescriptor(buffer, 1, fields, pointer, null) !== 0)
    try {
      return koffi.decode(pointer[0], 'char16_t', -1)
    } finally {
      free(pointer[0])
    }
  }
  return {
    async accessSignature(_file, path) {
      return signature(await descriptor(toNamespacedPath(path), 7), 7)
    },
    async copyAccess(_source, _destination, sourcePath, destinationPath) {
      const source = toNamespacedPath(sourcePath),
        destination = toNamespacedPath(destinationPath)
      // OWNER, GROUP and DACL. Set only differing fields so ordinary owners need no extra privilege.
      for (const field of [1, 2, 4]) {
        const original = await descriptor(source, field)
        const expected = signature(original, field)
        if (expected === signature(await descriptor(destination, field), field)) continue
        const control = original.readUInt16LE(2)
        const protection = field === 4 ? (control & 0x1000 ? 0x80000000 : 0x20000000) : 0
        // NTFS retains AUTO_INHERITED on a DACL write when AUTO_INHERIT_REQ accompanies it.
        if (field === 4 && control & 0x0400) original.writeUInt16LE(control | 0x0100, 2)
        checked((await write(destination, (field | protection) >>> 0, original)) !== 0)
        checked(expected === signature(await descriptor(destination, field), field))
      }
    },
    async exchange(target, replacement, backup) {
      // Flags zero requires the OS to preserve permissions and streams or report failure.
      if (
        !(await replace(
          toNamespacedPath(target),
          toNamespacedPath(replacement),
          toNamespacedPath(backup),
          0,
          null,
          null
        ))
      ) {
        // ERROR_UNABLE_TO_MOVE_REPLACEMENT_2 can leave the original in the backup.
        // An exclusive link repairs a missing target without overwriting a later external save.
        await link(backup, target).catch(() => undefined)
        throw new Error('Windows could not replace the workspace file.')
      }
      return backup
    }
  }
}

function unixExchange(lib: IKoffiLib, darwin: boolean) {
  const exchange = 2 // RENAME_SWAP on Darwin, RENAME_EXCHANGE on Linux
  if (darwin) {
    const swap = syscall(lib, 'int renamex_np(const char *, const char *, unsigned int)')
    return (target: string, draft: string) => swap(target, draft, exchange)
  }
  const cwd = -100 // AT_FDCWD
  try {
    const swap = syscall(lib, 'int renameat2(int, const char *, int, const char *, unsigned int)')
    return (target: string, draft: string) => swap(cwd, target, cwd, draft, exchange)
  } catch (error) {
    // musl exposes the kernel operation through syscall(2), without a renameat2 wrapper.
    const numbers: Partial<Record<NodeJS.Architecture, number>> = { x64: 316, arm64: 276 }
    const number = numbers[process.arch]
    if (!number) throw error
    // All renameat2 arguments are machine integers or pointers on these Linux ABIs.
    const invoke = syscall(lib, 'long syscall(long, long, const char *, long, const char *, long)')
    return (target: string, draft: string) => invoke(number, cwd, target, cwd, draft, exchange)
  }
}

async function loadReplacement(): Promise<FileReplacement> {
  if (process.platform === 'win32') return windowsReplacement()
  const { default: koffi } = await import('koffi')
  const libc = koffi.load(null)
  const darwin = process.platform === 'darwin'
  checked(darwin || process.platform === 'linux')
  const swap = unixExchange(libc, darwin)
  const access = darwin ? macAccess(koffi.errno, libc) : linuxAccess(libc)
  return {
    accessSignature: access.accessSignature,
    async copyAccess(source, destination) {
      const original = await source.stat(),
        staged = await destination.stat()
      checked((original.mode & 0o6000) === 0)
      if (original.uid !== staged.uid || original.gid !== staged.gid)
        await destination.chown(original.uid, original.gid)
      await destination.chmod(original.mode & 0o1777)
      await access.copyAccess(source, destination)
      const actual = await destination.stat()
      checked(
        actual.uid === original.uid && actual.gid === original.gid && actual.mode === original.mode
      )
    },
    async exchange(target, replacement) {
      checked((await swap(target, replacement)) === 0)
      return replacement
    }
  }
}

let native: Promise<FileReplacement> | undefined
export function workspaceFileReplacement() {
  return (native ??= loadReplacement())
}
