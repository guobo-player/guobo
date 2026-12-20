import { build } from 'vite'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

if (process.platform !== 'darwin') throw Error('请在 macOS 上构建客户端')
process.chdir(join(import.meta.dirname, '..'))
const out = resolve('dist-mac')
const app = join(out, 'Release', '果播.app')
const contents = join(app, 'Contents')
const resources = join(contents, 'Resources')
mkdirSync(out, { recursive: true })
await build({
  configFile: false, publicDir: false,
  build: {
    outDir: out, emptyOutDir: false,
    lib: { entry: 'macos/detect.js', formats: ['iife'], name: 'KuaiboMarks', fileName: () => 'marks.js' },
  },
})

const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
const flags = ['swiftc', '-module-cache-path', join(tmpdir(), 'kuaibo-mac-module-cache'),
  '-target', arch + '-apple-macosx14.0', '-O']
// Some upgrades leave two definitions of SwiftBridging. Mask only the obsolete
// duplicate for this compiler invocation, keeping the installed toolchain intact.
const include = join(execFileSync('xcode-select', ['-p'], { encoding: 'utf8' }).trim(), 'usr/include/swift')
const legacy = join(include, 'module.modulemap')
const current = join(include, 'bridging.modulemap')
const definitions = file => readFileSync(file, 'utf8').replace(/^\/\/.*$/gm, '').trim()
if (existsSync(legacy) && existsSync(current) && definitions(legacy) === definitions(current)) {
  const overlay = join(out, 'overlay.json')
  const empty = join(out, 'empty.modulemap')
  writeFileSync(empty, '')
  writeFileSync(overlay, JSON.stringify({ version: 0, roots: [
    { type: 'file', name: legacy, 'external-contents': empty },
  ] }))
  flags.push('-vfsoverlay', overlay)
}
if (process.env.GUOBO_DEMO === '1') flags.push('-D', 'LOCAL_LIBRARY')
const shared = ['macos/Library.swift', 'macos/FrameDetector.swift', 'macos/Video.swift']
const run = (exe, args) => execFileSync(exe, args, { stdio: 'inherit' })
if (process.argv[2] === '--test') {
  const smoke = join(out, 'Smoke')
  run('xcrun', [...flags, ...shared, 'macos/Smoke.swift', '-o', smoke])
  run(smoke, [join(out, 'marks.js'), ...process.argv.slice(3)])
} else {
  mkdirSync(join(contents, 'MacOS'), { recursive: true })
  mkdirSync(resources, { recursive: true })
  const executable = join(contents, 'MacOS/Kuaibo')
  run('xcrun', [...flags, ...shared, 'macos/PlayerModel.swift', 'macos/Updates.swift', 'macos/Client.swift', '-o', executable])
  copyFileSync(join(out, 'marks.js'), join(resources, 'marks.js'))
  copyFileSync('macos/Info.plist', join(contents, 'Info.plist'))
  for (const image of ['kuaibo.png', 'kuaibo-drama.png']) {
    copyFileSync(join('public', image), join(resources, image))
  }
  const icons = join(out, 'AppIcon.iconset')
  mkdirSync(icons, { recursive: true })
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = String(size * scale)
      const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
      execFileSync('sips', ['-z', pixels, pixels, 'public/kuaibo.png', '--out', join(icons, name)])
    }
  }
  run('iconutil', ['-c', 'icns', icons, '-o', join(resources, 'AppIcon.icns')])
  run('codesign', ['--force', '--sign', '-', app])
  run('codesign', ['--verify', '--strict', app])
  const zip = join(out, 'Release', 'guobo-macos-' + arch + '.zip')
  run('ditto', ['-c', '-k', '--keepParent', '--norsrc', app, zip])
  console.log(app, zip)
}
