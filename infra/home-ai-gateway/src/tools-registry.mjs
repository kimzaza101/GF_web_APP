/**
 * Tools Registry & Dynamic Schema Loader (Section 4 of ai_assistant_architecture_v1.md)
 * Dynamically provides tool schemas based on the detected domain to minimize context overhead
 */

export const ALL_TOOLS = {
  tasks: [
    {
      type: "function",
      function: {
        name: "create_task",
        description: "สร้างงานใหม่ในรายการสิ่งที่ต้องทำ (To-Do list)",
        parameters: {
          type: "object",
          properties: {
            title: {
              type: "string",
              description: "ชื่องาน เช่น 'ซื้อผลไม้', 'เตรียมสไลด์'",
            },
            priority: {
              type: "string",
              enum: ["low", "medium", "high"],
              description: "ระดับความสำคัญ",
            },
            due_at: {
              type: "string",
              description:
                "วันเวลาที่ต้องทำเสร็จในรูปแบบ ISO-8601 เช่น '2026-10-09T18:00:00+07:00'",
            },
          },
          required: ["title"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_tasks",
        description:
          "ดูรายการงานที่มีอยู่ทั้งหมดหรือตามสถานะ (Alias: list_tasks)",
        parameters: {
          type: "object",
          properties: {
            status: {
              type: "string",
              enum: ["pending", "in_progress", "completed", "todo"],
            },
            limit: {
              type: "number",
              description: "จำนวนสูงสุดที่ต้องการดู (1-50)",
            },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "list_tasks",
        description: "ดูรายการงานที่มีอยู่ทั้งหมดหรือตามสถานะ",
        parameters: {
          type: "object",
          properties: {
            status: {
              type: "string",
              enum: ["pending", "in_progress", "completed", "todo"],
            },
            limit: {
              type: "number",
              description: "จำนวนสูงสุดที่ต้องการดู (1-50)",
            },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "update_task",
        description:
          "แก้ไขรายละเอียดของงานที่มีอยู่ เช่น ชื่อ ความสำคัญ หรือวันกำหนดส่ง",
        parameters: {
          type: "object",
          properties: {
            id: { type: "string", description: "รหัสงาน (UUID)" },
            title: { type: "string", description: "ชื่องานใหม่" },
            priority: {
              type: "string",
              enum: ["low", "medium", "high"],
              description: "ระดับความสำคัญใหม่",
            },
            due_at: {
              type: "string",
              description: "วันเวลาที่ต้องทำเสร็จใหม่ ISO-8601",
            },
            status: {
              type: "string",
              enum: ["pending", "in_progress", "completed", "todo"],
            },
          },
          required: ["id"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "complete_task",
        description: "ทำเครื่องหมายว่างานนี้เสร็จสมบูรณ์แล้ว",
        parameters: {
          type: "object",
          properties: {
            id: { type: "string", description: "รหัสงาน (UUID)" },
          },
          required: ["id"],
        },
      },
    },
  ],
  calendar: [
    {
      type: "function",
      function: {
        name: "create_event",
        description: "เพิ่มนัดหมายใหม่ลงในปฏิทิน",
        parameters: {
          type: "object",
          properties: {
            title: {
              type: "string",
              description: "หัวข้อนัดหมาย เช่น 'ประชุมทีม', 'พบแพทย์'",
            },
            start_at: {
              type: "string",
              description:
                "เวลาเริ่มต้นในรูปแบบ ISO-8601 เช่น '2026-10-10T09:00:00+07:00'",
            },
            end_at: {
              type: "string",
              description:
                "เวลาสิ้นสุดในรูปแบบ ISO-8601 เช่น '2026-10-10T10:30:00+07:00'",
            },
            location: {
              type: "string",
              description: "สถานที่หรือลิงก์ออนไลน์",
            },
          },
          required: ["title", "start_at"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_events",
        description: "ค้นหานัดหมายในช่วงวันเวลาที่กำหนด (Alias: list_events)",
        parameters: {
          type: "object",
          properties: {
            start_at: {
              type: "string",
              description: "เวลาเริ่มต้นของช่วงที่ต้องการค้นหา ISO-8601",
            },
            end_at: {
              type: "string",
              description: "เวลาสิ้นสุดของช่วงที่ต้องการค้นหา ISO-8601",
            },
            limit: { type: "number", description: "จำนวนสูงสุด (1-50)" },
          },
          required: ["start_at", "end_at"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "list_events",
        description: "ค้นหานัดหมายในช่วงวันเวลาที่กำหนด",
        parameters: {
          type: "object",
          properties: {
            start_at: {
              type: "string",
              description: "เวลาเริ่มต้นของช่วงที่ต้องการค้นหา ISO-8601",
            },
            end_at: {
              type: "string",
              description: "เวลาสิ้นสุดของช่วงที่ต้องการค้นหา ISO-8601",
            },
            limit: { type: "number", description: "จำนวนสูงสุด (1-50)" },
          },
          required: ["start_at", "end_at"],
        },
      },
    },
  ],
  notes: [
    {
      type: "function",
      function: {
        name: "create_note",
        description: "บันทึกข้อความหรือไอเดียส่วนตัว",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string", description: "หัวข้อบันทึก" },
            content: { type: "string", description: "เนื้อหาบันทึก" },
          },
          required: ["content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "search_notes",
        description: "ค้นหาบันทึกตามคำหรือวลีภาษาไทย",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "คำค้นหา" },
            limit: { type: "number", description: "จำนวนสูงสุด (1-50)" },
          },
          required: ["query"],
        },
      },
    },
  ],
  reminders: [
    {
      type: "function",
      function: {
        name: "create_reminder",
        description: "สร้างการแจ้งเตือนความจำในเวลาที่กำหนด",
        parameters: {
          type: "object",
          properties: {
            message: { type: "string", description: "ข้อความแจ้งเตือน" },
            remind_at: {
              type: "string",
              description: "วันเวลาที่ต้องการให้เตือนในรูปแบบ ISO-8601",
            },
            repeat: {
              type: "string",
              enum: ["none", "daily", "weekly"],
              description: "การทำซ้ำ",
            },
          },
          required: ["message", "remind_at"],
        },
      },
    },
  ],
};

export function getDynamicToolSchemas(domains = []) {
  if (!Array.isArray(domains) || domains.length === 0) {
    // Return all primary tools if domain is unspecified
    return Object.values(ALL_TOOLS).flat();
  }

  const selected = [];
  for (const domain of domains) {
    if (ALL_TOOLS[domain]) {
      selected.push(...ALL_TOOLS[domain]);
    }
  }

  return selected.length > 0 ? selected : Object.values(ALL_TOOLS).flat();
}
