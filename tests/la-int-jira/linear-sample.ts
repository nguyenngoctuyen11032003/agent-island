/** Mẫu phản hồi GraphQL của Linear (theo dạng tài liệu). */
export const INLINE_LINEAR_SAMPLE = {
  data: { viewer: { assignedIssues: {
    nodes: [
      { identifier: "ENG-5", title: "Sửa đồng bộ", dueDate: "2026-06-09", priority: 2, state: { name: "In Progress" } },
      { identifier: "ENG-9", title: "Viết test", dueDate: "2026-06-20", priority: 3, state: { name: "Todo" } },
      { identifier: "ENG-11", title: "Dọn nợ kỹ thuật", dueDate: null, priority: 0, state: { name: "Backlog" } },
    ],
    pageInfo: { hasNextPage: false },
  } } },
};
