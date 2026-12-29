import { toast } from "react-toastify";

import ResourceApiClient from "../api-client/clients/ResourceApiClient";
import { errorMessage } from "../devices/cards/api";
import { notifyResourceUpdated } from "../ui/resource-editor/resourceEvents";
import { toastWithUndo } from "../toasts/undoToast";

const client = () => ResourceApiClient.getInstance();

/** Takes a device out of the trash; tells whether it worked. */
export async function restoreDevice(path: string, id: string, name: string): Promise<boolean> {
    try {
        await client().untrash(path, id);
        notifyResourceUpdated({ path, id });
        toast.success(`« ${name} » est de retour`);
        return true;
    } catch (error) {
        toast.error(`Impossible de restaurer « ${name} » : ${errorMessage(error, "le serveur a refusé.")}`);
        return false;
    }
}

/**
 * Puts a device in the trash, with "Annuler" in the message to take it back
 * at once. Throws when the server refuses (the caller shows why).
 */
export async function trashDevice(path: string, id: string, name: string): Promise<void> {
    await client().remove(path, id);
    notifyResourceUpdated({ path, id });
    toastWithUndo(`« ${name} » est dans la corbeille`, () => restoreDevice(path, id, name));
}

/** Deletes for good a device of the trash. Throws when the server refuses. */
export async function purgeDevice(path: string, id: string): Promise<void> {
    await client().purge(path, id);
    notifyResourceUpdated({ path, id });
}
