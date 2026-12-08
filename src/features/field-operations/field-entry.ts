const idAndName = { id: true, name: true } as const;

export const fieldEntryWith = {
  columns: {
    id: true,
    name: true,
    acres: true,
  },
  with: {
    farmer: {
      columns: idAndName,
      with: {
        station: { columns: idAndName },
        family: { columns: idAndName },
      },
    },
    assignedOfficer: {
      columns: idAndName,
    },
  },
} as const;

export const createdByWith = {
  columns: {
    id: true,
    name: true,
    email: true,
  },
} as const;
