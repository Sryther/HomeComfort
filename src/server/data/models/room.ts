/**
 * The room of a device ("Salon", "Chambre"…), used by the app to group the
 * devices on its home page. Empty by default: the device is then listed under
 * "Sans pièce".
 */
export const roomField = {
    title: "Pièce",
    description: "Pièce où se trouve l’équipement, pour le regrouper sur l’accueil. Vide : « Sans pièce ».",
    example: "Salon",
    format: "room",
    type: String,
    required: false,
    trim: true,
    default: "",
};
