import React from "react";
import { Button, Stack } from "@mui/material";
import { toast } from "react-toastify";

import ResourceApiClient from "../api-client/clients/ResourceApiClient";
import { errorMessage } from "../devices/cards/api";
import { notifyResourceUpdated } from "../ui/resource-editor/resourceEvents";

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
    const toastId = toast.info(
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between", width: "100%" }}>
            <span>« {name} » est dans la corbeille</span>
            <Button size="small" color="inherit" variant="outlined" sx={{ flexShrink: 0 }}
                    onClick={(event) => { event.stopPropagation(); toast.dismiss(toastId); restoreDevice(path, id, name); }}>
                Annuler
            </Button>
        </Stack>,
        { autoClose: 8000, closeOnClick: false },
    );
}

/** Deletes for good a device of the trash. Throws when the server refuses. */
export async function purgeDevice(path: string, id: string): Promise<void> {
    await client().purge(path, id);
    notifyResourceUpdated({ path, id });
}
