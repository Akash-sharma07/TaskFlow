import ActivityHeatmap from "../components/ActivityHeatmap";

export default function Activities() {
  return (
    <main className="page-container activities-page">
      <div className="activities-page-header">
        <h1>Activities</h1>
        <p>
          Track your daily activity, app visits, and task progress.
        </p>
      </div>

      <ActivityHeatmap />
    </main>
  );
}