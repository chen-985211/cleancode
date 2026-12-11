import { createInterface } from 'node:readline'
import process from 'node:process'

function printSwatches(row) {
  const reset = '\x1b[0m'
  const cells = [
    '\x1b[38;2;217;117;32m████',
    '\x1b[48;2;36;149;156m    ',
    '\x1b[48;2;232;234;235m    ',
    '\x1b[48;2;58;61;64m    ',
    ...JSON.parse(process.env.CLEANCODE_TEST_SWATCHES).map((color) => {
      const rgb = color
        .slice(1)
        .match(/../g)
        .map((channel) => Number.parseInt(channel, 16))
        .join(';')
      return `\x1b[38;2;${rgb}m████`
    })
  ]
  process.stdout.write('RGB-' + row + ' ' + cells.join(reset + ' ') + reset + '\r\n')
}

process.stdout.write('\x1b[2J\x1b[H\x1b[?25lProgram-selected truecolor\r\n')
printSwatches('old')
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim() === 'new') printSwatches('new')
})
