import { createInterface } from 'node:readline'
import process from 'node:process'

function printSwatches(row) {
  const reset = '\x1b[0m'
  const cells = [
    '\x1b[38;2;217;117;32m████',
    '\x1b[48;2;36;149;156m    ',
    '\x1b[48;2;232;234;235m    ',
    '\x1b[48;2;58;61;64m    ',
    '\x1b[38;2;120;110;89m████',
    '\x1b[38;2;91;119;89m████',
    '\x1b[38;2;246;226;183m████',
    '\x1b[38;2;171;223;167m████'
  ]
  process.stdout.write(
    'RGB-' + row + ' ' + cells.join(reset + ' ') + reset + '   FG / BG / composer / status\r\n'
  )
}

process.stdout.write('\x1b[2J\x1b[H\x1b[?25lProgram-selected truecolor\r\n')
printSwatches('old')
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim() === 'new') printSwatches('new')
})
