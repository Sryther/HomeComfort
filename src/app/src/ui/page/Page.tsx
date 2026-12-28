import React from "react";
import { Box, Stack, Typography } from "@mui/material";

import NotificationBell from "../notifications/NotificationBell";

export default function Page(props: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Box>
      <Stack
        direction="row"
        sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 3, flexWrap: 'wrap', gap: 1.5 }}
      >
        <Box>
          <Typography variant="h5" component="h1">{props.title}</Typography>
          {props.subtitle && (
            <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
              {props.subtitle}
            </Typography>
          )}
        </Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          {props.right}
          <NotificationBell />
        </Stack>
      </Stack>
      {props.children}
    </Box>
  );
}
