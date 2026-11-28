#!/usr/bin/env node
// A stand-in `glab` for tests: answers the app's two call shapes from recorded fixtures and never touches the network.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'main', 'kanban', 'fixtures')
const args = process.argv.slice(2)

const fixture = (name) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf-8'))

/** Read on every call, so a test can change the token's scopes while the app runs. */
function state() {
  const file = process.env.FAKE_GLAB_STATE
  const saved = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : {}
  return { scopes: Array.isArray(saved.scopes) ? saved.scopes : ['read_api'], tokenDelayMs: Number(saved.tokenDelayMs) || 0 }
}

function log(entry) {
  if (process.env.FAKE_GLAB_LOG) appendFileSync(process.env.FAKE_GLAB_LOG, `${JSON.stringify({ t: new Date().toISOString(), ...entry })}\n`)
}

function fail(message, code = 1) {
  process.stderr.write(`${message}\n`)
  process.exit(code)
}

function field(name) {
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === '-f' && args[i + 1].startsWith(`${name}=`)) return args[i + 1].slice(name.length + 1)
  }
  return undefined
}

function answer() {
  const { scopes } = state()
  if (args[0] !== 'api' || args[1] !== '--hostname' || !args[2]) fail(`fake glab: unsupported call: ${args.join(' ')}`, 2)
  const rest = args.slice(3)
  if (rest.join(' ') === '--method GET personal_access_tokens/self') return { ...fixture('token-read-api.json'), scopes }
  if (rest[0] !== 'graphql') fail(`fake glab: unsupported call: ${args.join(' ')}`, 2)
  const query = field('query') ?? ''
  if (/mutation/i.test(query)) fail('fake glab: a mutation was sent', 3)
  const empty = { data: { project: { workItems: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } } }
  if (query.includes('KanbanBoard')) return fixture('board.json')
  if (query.includes('KanbanOpenCards')) return field('after') ? empty : fixture('open-cards.json')
  if (query.includes('KanbanClosedCards')) return field('after') ? empty : fixture('closed-cards.json')
  fail('fake glab: unknown GraphQL query', 2)
}

log({ argv: args })
const reply = answer()
const tokenCheck = args.includes('personal_access_tokens/self')
setTimeout(() => process.stdout.write(JSON.stringify(reply)), tokenCheck ? state().tokenDelayMs : 0)
