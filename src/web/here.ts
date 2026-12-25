import { AsyncLocalStorage } from 'node:async_hooks';

/** Adresse der laufenden Anfrage – für Bausteine wie PageHead, die keinen Zugriff auf den Kontext haben. */
export const hereStore = new AsyncLocalStorage<string>();
export const here = () => hereStore.getStore() ?? '';
