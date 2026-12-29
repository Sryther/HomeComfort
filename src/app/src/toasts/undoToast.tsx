import React from "react";
import { Button, Stack } from "@mui/material";
import { toast } from "react-toastify";

/**
 * A message with "Annuler", for an action done at once that can be taken
 * back: deleting, pausing. `undo` shows its own messages (success or failure).
 */
export function toastWithUndo(message: string, undo: () => unknown, { autoClose = 8000 }: { autoClose?: number } = {}): void {
    const toastId = toast.info(
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between", width: "100%" }}>
            <span>{message}</span>
            <Button size="small" color="inherit" variant="outlined" sx={{ flexShrink: 0 }}
                    onClick={(event) => { event.stopPropagation(); toast.dismiss(toastId); undo(); }}>
                Annuler
            </Button>
        </Stack>,
        { autoClose, closeOnClick: false },
    );
}
