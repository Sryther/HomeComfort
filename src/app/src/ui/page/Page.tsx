import React from "react";
import { Box, Typography } from "@mui/material";

import NotificationBell from "../notifications/NotificationBell";

export default function Page(props: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Box>
      {/* Narrow screens: the title and the bell on one line, the page's buttons under them. */}
      <Box
        sx={{
          display: "grid",
          alignItems: "center",
          columnGap: 1.5,
          rowGap: 1.5,
          mb: 3,
          ...(props.right
            ? {
              gridTemplateColumns: { xs: "minmax(0, 1fr) auto", md: "minmax(0, 1fr) auto auto" },
              gridTemplateAreas: { xs: '"title bell" "right right"', md: '"title right bell"' },
            }
            : { gridTemplateColumns: "minmax(0, 1fr) auto", gridTemplateAreas: '"title bell"' }),
        }}
      >
        <Box sx={{ gridArea: "title", minWidth: 0 }}>
          <Typography variant="h5" component="h1">{props.title}</Typography>
          {props.subtitle && (
            <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
              {props.subtitle}
            </Typography>
          )}
        </Box>
        {props.right && <Box sx={{ gridArea: "right", display: "flex", justifyContent: { xs: "flex-start", md: "flex-end" } }}>{props.right}</Box>}
        <Box sx={{ gridArea: "bell" }}><NotificationBell /></Box>
      </Box>
      {props.children}
    </Box>
  );
}
