// Module resolve hook for offline mode (see register.mjs).
// Add one more branch here for each local stand-in you write (an MCP client, a planner, a model).

const here = new URL('./', import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@armoriq/sdk') {
    return { url: new URL('armoriq-sdk.mjs', here).href, format: 'module', shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
