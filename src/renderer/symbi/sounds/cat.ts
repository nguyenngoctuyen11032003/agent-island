export default import.meta.glob<string>("./cat/*.wav", { eager: true, query: "?inline", import: "default" });
