export const modLicensesPath = '/api/mod-licenses';

export type LicenseDocument = {
  entry: string; text: string; kind: string; scope: 'artifact' | 'mod' | 'assets'; shared: boolean;
  mismatch?: string;
};
export type ModLicense = {
  id: string; name: string; version: string; licenses: string[]; status: string;
  documents?: LicenseDocument[];
  documentsIncomplete?: true;
  declarationSources?: string[];
};
export type ModLicenseGroup = { server: string; name: string; mods: ModLicense[]; previous?: ModLicense[] };
