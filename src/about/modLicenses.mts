export const modLicensesPath = '/api/mod-licenses';

export type ModLicense = { id: string; name: string; version: string; licenses: string[]; status: string };
export type ModLicenseGroup = { server: string; name: string; mods: ModLicense[] };
