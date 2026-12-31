export const optionalProviderConfig = (
  provider: string,
  keys: string[],
  source: NodeJS.ProcessEnv = process.env,
): { enabled: boolean; values: Record<string, string> } => {
  const values = keys.reduce<Record<string, string>>((config, key) => {
    config[key] = source[key]?.trim() || "";
    return config;
  }, {});
  const configuredKeys = keys.filter((key) => values[key]);

  if (configuredKeys.length > 0 && configuredKeys.length !== keys.length) {
    const missingKeys = keys.filter((key) => !values[key]);
    throw new Error(
      `${provider} configuration is incomplete. Set all of ${keys.join(", ")} or none to disable it; missing: ${missingKeys.join(", ")}`,
    );
  }

  return { enabled: configuredKeys.length === keys.length, values };
};
