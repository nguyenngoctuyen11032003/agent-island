export default import.meta.glob<string>("./dog/*.wav", { eager: true, query: "?inline", import: "default" });
