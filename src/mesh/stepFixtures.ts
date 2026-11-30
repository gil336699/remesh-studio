// Reading the STEP test models in Node, for tests.
import { readFileSync } from 'node:fs'
import occtimportjs from 'occt-import-js'
import { cleanWithCad } from './cad'
import { STEP_PARAMS, stepToMesh, type OcctResult } from './step'
import type { Mesh } from './types'

type Occt = { ReadStepFile(b: Uint8Array, p: typeof STEP_PARAMS): OcctResult }
export const occt: Promise<Occt> = occtimportjs()
export const readStepRaw = async (name: string) => stepToMesh((await occt).ReadStepFile(new Uint8Array(readFileSync(`test-fixtures/${name}.step`)), STEP_PARAMS))
export async function readStep(name: string): Promise<Mesh> {
  return cleanWithCad(await readStepRaw(name), 0.05).mesh
}
