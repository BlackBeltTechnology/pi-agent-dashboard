# Ticket board

A read-only board of a folder's git-native tickets (`tickets/`), as a pi-dashboard plugin. It ships with the dashboard
and shows itself only in folders that have `tickets/config.yaml`.

- One column per workflow state of `config.yaml`, in its order and with its labels. Nothing about a project is built in.
- Cards sorted by `rank`; filters in the URL; a panel per ticket at `/folder/<folder>/tickets/<KEY>`.
- Changes made in a terminal or by `git pull` appear within a second.
- The top bar shows the branch, uncommitted ticket changes, and tickets that could not be read.

## Read-only

The board never changes a ticket. Its server has four `GET` routes and calls three read operations of
`@blackbelt-technology/tix-api`: `board`, `show` and `preview`. Git is read with `--no-optional-locks` and never fetched.

To change a ticket, copy the `tix` command from its panel and run it in a terminal. Only that needs the `tix` command;
the board itself works without it.

## Turning it off

Directory Settings › Session cards › "Tickets pill" › Hide removes the entry and the menu item for that folder.

## Limits

- At most three folders are watched for changes at once. Others are read again every 60 seconds, and their top bar says
  "Live updates off".
- An index that nobody used for ten minutes is dropped, and built again when the board is opened.
- Details are read one ticket at a time, for at most 10 seconds. A ticket of more than 16 MiB is shown shortened.

## Development

`src/__tests__/fixtures/` holds the scripted ticket API and the generated trees. The design mockups use data made from
the public JNG Jira: `openspec/changes/archive/*-add-ticket-boardui/mockups/`.
