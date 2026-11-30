// occt-import-js ships no types. Only the tests import it (the app loads it at run time in the STEP worker).
declare module 'occt-import-js' {
  const occtimportjs: () => Promise<{ ReadStepFile(bytes: Uint8Array, params: object): import('./mesh/step').OcctResult }>
  export default occtimportjs
}
