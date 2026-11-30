import DcWorkspacePage from "../components/dc/DcWorkspacePage";

export default function DcCprPage() {
  return (
    <DcWorkspacePage
      fixedType="CPR"
      section="cpr"
     
      title="Concrete pouring requests"
      subtitle="One table per department and project. Each Word file holds the cover, the same cover again, then the checklist."
    />
  );
}
