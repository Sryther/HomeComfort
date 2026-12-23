import React from "react";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

/** The short messages after an action ("Clim salon : allumée"). One container only: two showed every message twice. */
export default function Toasts() {
    return (
        <ToastContainer
            position="top-right"
            autoClose={4000}
            limit={3}
            newestOnTop
            closeOnClick
            pauseOnFocusLoss
            draggable
            pauseOnHover
            theme="dark"
        />
    );
}
