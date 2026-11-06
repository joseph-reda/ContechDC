/**
 * Real option values and record titles taken from the running Contech
 * workspace, so both page-direction previews show the product's own content
 * rather than invented sample data.
 */

export const PROJECTS = ["D6-A3", "A3", "A2", "D6-A6", "BADYA-D1", "BADYA-D6"];

export const LOCATIONS_BY_PROJECT = {
  "D6-A3": ["A3-01-05"],
  A3: ["A2-05-05", "A3-04-04"],
  A2: ["D6-A3"],
  "D6-A6": ["A6-02-01", "A6-02-02"],
  "BADYA-D1": ["D1-01-01", "D1-01-02"],
  "BADYA-D6": ["A6-02-01", "A6-02-02", "A7-02-01", "A7-02-02"],
};

export const FLOORS = ["SOG", "Ground Floor", "1st Floor", "2nd Floor", "3rd Floor", "Roof", "Common Area"];

export const REQUEST_TYPES = [
  {
    id: "IR",
    label: "Inspection request",
    descriptions: [
      "Excavation",
      "Backfilling",
      "Formwork",
      "Steel Reinforcement",
      "Concrete Works",
      "Masonry Works",
    ],
  },
  {
    id: "CPR",
    label: "Concrete pouring",
    descriptions: ["Slab", "Column", "Beam", "Wall", "Foundation", "Raft", "Stair"],
  },
];

export const RECENT_RECORDS = [
  {
    number: "BADYA-CON-D6-A3-IR-ST-095",
    title: "Formwork For Roof (TRIO-CM) At A3-01-05",
    date: "07 Sep 2026",
    status: "Completed",
  },
  {
    number: "BADYA-CON-D6-A3-IR-ST-002",
    title: "Excavation For SOG (TRIO-CM) At A3-01-05",
    date: "07 Sep 2026",
    status: "Completed",
  },
  {
    number: "BADYA-CON-D6-A3-TR-ST-001",
    title: "Concrete Cube Test At A2-05-05",
    date: "01 Oct 2026",
    status: "Completed",
  },
];

export const ENGINEER = {
  username: "civil",
  department: "Civil",
};
