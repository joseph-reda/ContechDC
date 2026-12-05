import DcWorkspacePage from "../components/dc/DcWorkspacePage";
import { useFeature } from "../components/instanceContext";

export default function DcCprPage() {
  const checklistEnabled = useFeature("checklist");
  return (
    <DcWorkspacePage
      fixedType="CPR"
      section="cpr"
     
      title="Concrete pouring requests"
      subtitle={checklistEnabled
        ? "One table per department and project. Each Word file holds the cover, the same cover again, then the checklist."
        : "One table per department and project. Each Word file holds the cover, then the same cover again."}
    />
  );
}
