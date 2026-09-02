import type { MarketDataProvider } from "./types";
import { yahooProvider } from "./yahoo.server";

// Registro de provedores. Para trocar a fonte de dados basta registrar outra
// implementação de MarketDataProvider e apontar DEFAULT_PROVIDER_CODE (ou a
// prioridade em data_providers). Os motores de análise não mudam.
const REGISTRY: Record<string, MarketDataProvider> = {
  [yahooProvider.code]: yahooProvider,
};

export const DEFAULT_PROVIDER_CODE = yahooProvider.code;

export function getProvider(code?: string | null): MarketDataProvider {
  const provider = REGISTRY[code ?? DEFAULT_PROVIDER_CODE];
  if (!provider) throw new Error(`Provedor de dados não implementado: ${code}`);
  return provider;
}

export function listProviders(): MarketDataProvider[] {
  return Object.values(REGISTRY);
}
