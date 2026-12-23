import React from "react";
import {
    Alert, AlertTitle,
    Backdrop,
    Box,
    Button,
    CircularProgress,
    Divider, ListItemIcon,
    ListItemText,
    Menu,
    MenuItem
} from "@mui/material";
import * as uuid from "uuid";
import _ from "lodash";
import {Edit} from "@mui/icons-material";

import './AbstractDevice.css';
import ResourceEditorDialog, {EditableResource} from "../../ui/resource-editor/ResourceEditorDialog";

export interface IAbstractDeviceState {
    isMenuOpen: boolean,
    isLoading: boolean,
    isDeviceInformationModalOpen: boolean,
    isBackdropOpen: boolean,
    isRefreshDataRunning: boolean,
    hasRisenAnError: boolean
}

export interface IAbstractDeviceProps {
    itemDefinitionName?: string
}

abstract class AbstractDevice<IProps extends IAbstractDeviceProps, IState extends IAbstractDeviceState> extends React.Component<IProps, IState> {
    menuAnchorEl: any;
    refreshDataHandle?: ReturnType<typeof setInterval>;
    updateDeviceInformationItem: React.JSX.Element;

    state: any = {
        isMenuOpen: false,
        isLoading: false,
        isDeviceInformationModalOpen: false,
        isBackdropOpen: false,
        isRefreshDataRunning: false,
        hasRaisenAnError: false
    };

    constructor(props: any) {
        super(props);
        this.menuAnchorEl = null;
        this.updateDeviceInformationItem = (
            <MenuItem key={uuid.v4()} onClick={async () => this.openDeviceInformationModal.bind(this)()}>
                <ListItemIcon><Edit /></ListItemIcon>
                <ListItemText>{this.props.itemDefinitionName || "Editer l'équipement"}</ListItemText>
            </MenuItem>
        );
    }

    async internalRefreshData() {
        if (this.state.hasRisenAnError) {
            if (this.refreshDataHandle) {
                clearTimeout(this.refreshDataHandle);
            }

            return Promise.resolve();
        }
        if (this.state.isRefreshDataRunning) {
            return Promise.resolve();
        }

        return this.refreshData.bind(this)()
            .then((result: any) => {
                this.setState({
                    isRefreshDataRunning: false
                });
                return Promise.resolve(result);
            })
            .catch((e: any) => {
                this.setState({
                    isRefreshDataRunning: false,
                    hasRisenAnError: true
                });

                if (this.refreshDataHandle) {
                    clearTimeout(this.refreshDataHandle);

                    setTimeout(() => {
                        this.setState({
                            hasRisenAnError: false
                        });
                        this.internalRefreshData.bind(this);
                        this.refreshDataHandle = setInterval(this.internalRefreshData.bind(this), 5000);
                    }, 115000);
                }

                return Promise.reject(e);
            });
    }

    async componentDidMount() {
        try {
            await this.internalRefreshData();
            this.refreshDataHandle = setInterval(this.internalRefreshData.bind(this), 5000);
        } catch(error) {
            console.error(error);
        }
    }

    componentWillUnmount() {
        if (this.refreshDataHandle) {
            clearTimeout(this.refreshDataHandle);
        }
    }

    abstract refreshData(): Promise<any>;

    openMenu(event: React.MouseEvent<HTMLButtonElement>): void {
        this.menuAnchorEl = event.currentTarget;
        this.setState({ isMenuOpen: true });
    }

    closeMenu(): void {
        this.setState({ isMenuOpen: false });
    }

    async openDeviceInformationModal(): Promise<void> {
        this.closeMenu();
        this.setState({ isDeviceInformationModalOpen: true });
    }

    handleDeviceInformationCloseModal(): void {
        this.setState({ isDeviceInformationModalOpen: false });
    }

    openBackdrop(): void {
        this.setState({ isBackdropOpen: true });
    }

    closeBackdrop(): void {
        this.setState({ isBackdropOpen: false });
    }

    renderError(): React.JSX.Element | null {
        return this.state.hasRisenAnError ? (
            <Alert severity="error">
                {/*<AlertTitle>Oops</AlertTitle>*/}
                Une erreur est survenue !
            </Alert>
        ) : null;
    }

    renderMenu(items: Array<React.JSX.Element> = []): React.JSX.Element {
        return (
            <Menu
                anchorEl={this.menuAnchorEl}
                open={!_.isNil(this.state) && this.state.isMenuOpen}
                onClose={this.closeMenu.bind(this)}
                slotProps={{
                    list: {
                        'aria-labelledby': 'basic-button',
                    },
                }}
            >
                {items}
                {items.length > 0 && this.getEditableResource() ? <Divider key={`divideEdition-${uuid.v4()}`} /> : null}
                {this.getEditableResource() ? this.updateDeviceInformationItem : null}
            </Menu>
        );
    }

    renderBackdrop(): React.JSX.Element {
        return (
            <Backdrop
                sx={{ color: '#fff', zIndex: (theme) => theme.zIndex.drawer + 1 }}
                open={this.state.isBackdropOpen}
            >
                <CircularProgress color="inherit" />
            </Backdrop>
        )
    }

    /**
     * Edition form of the resource, generated from its schema, with the history of
     * its previous configurations.
     */
    renderInformationModal(): React.JSX.Element | null {
        const resource = this.getEditableResource();
        if (!resource || !this.state.isDeviceInformationModalOpen) {
            return null;
        }

        return (
            <ResourceEditorDialog
                open={this.state.isDeviceInformationModalOpen}
                resource={resource}
                title={this.props.itemDefinitionName || "Editer l'équipement"}
                onClose={this.handleDeviceInformationCloseModal.bind(this)}
                onSaved={() => { this.internalRefreshData().catch(console.error); }}
            />
        );
    }

    abstract getDeviceInformation(): Promise<any>;

    /**
     * The resource edited by "Editer…" in the menu (its collection path under
     * `/api` and its id), or `null` when it cannot be edited.
     */
    abstract getEditableResource(): EditableResource | null;
}

export default AbstractDevice;
