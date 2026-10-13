const MAX_VISIBLE_ROWS = 10;

function normalizedTaskTitle(value) {
  return typeof value === "string"
    ? value.normalize("NFC").replace(/\s+/gu, " ").trim().toLowerCase()
    : "";
}

function safeDisplayLabel(value) {
  return typeof value === "string"
    ? value
        .normalize("NFC")
        .replace(/[\u0000-\u001f\u007f]/gu, " ")
        .replace(/\s+/gu, " ")
        .trim()
        .slice(0, 160)
    : "";
}

function safeLocalClock(value) {
  if (typeof value !== "string") return null;
  const match =
    /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?[+-]\d{2}:\d{2}$/u.exec(
      value,
    );
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${match[1]}:${match[2]}`;
}

function safeReceiptRows(value, type) {
  if (!Array.isArray(value)) return null;
  return value
    .map((record) => {
      const title = safeDisplayLabel(record?.title);
      if (!title) return null;
      if (type === "event") {
        return {
          title,
          start: safeLocalClock(record.start_at_local),
          end: safeLocalClock(record.end_at_local),
        };
      }
      return { title, due: safeLocalClock(record.due_at_local) };
    })
    .filter(Boolean);
}

function formatRows(rows, { isEnglish, truncated, type }) {
  const visible = rows.slice(0, MAX_VISIBLE_ROWS);
  const labels = visible.map((row) => {
    let detail = "";
    if (type === "event" && row.start) {
      detail = isEnglish
        ? ` (${row.start}${row.end ? `–${row.end}` : ""})`
        : ` (เวลา ${row.start}${row.end ? `–${row.end}` : ""})`;
    } else if (type === "task" && row.due) {
      detail = isEnglish ? ` (due ${row.due})` : ` (เวลา ${row.due})`;
    }
    return `“${row.title}”${detail}`;
  });

  if (rows.length === 0) {
    labels.push(
      truncated
        ? isEnglish
          ? "no matching items in the returned portion"
          : "ไม่พบรายการในข้อมูลส่วนที่ส่งกลับ"
        : isEnglish
          ? "none"
          : "ไม่มีรายการ",
    );
  }

  const omitted = Math.max(0, rows.length - visible.length);
  if (omitted > 0) {
    labels.push(isEnglish ? `and ${omitted} more` : `และอีก ${omitted} รายการ`);
  }
  if (truncated) {
    labels.push(
      isEnglish ? "the System result is incomplete" : "ผลอ่านจาก System ไม่ครบ",
    );
  }
  return labels.join(", ");
}

export function structuredReadReply({ routed, receipts, locale }) {
  if (!Array.isArray(receipts)) return null;
  const isEnglish = typeof locale === "string" && locale.startsWith("en");
  const agendaReceipt = receipts.find(
    (receipt) => receipt.executorKey === "agenda.today.read",
  );
  const taskReceipt = receipts.find(
    (receipt) => receipt.executorKey === "tasks.today.read",
  );
  const eventReceipt = receipts.find(
    (receipt) => receipt.executorKey === "events.today.read",
  );

  if (
    agendaReceipt?.status === "succeeded" &&
    agendaReceipt.effect === "read"
  ) {
    const taskRows = safeReceiptRows(agendaReceipt.data?.tasks, "task");
    const eventRows = safeReceiptRows(agendaReceipt.data?.events, "event");
    if (taskRows && eventRows) {
      const tasks = formatRows(taskRows, {
        isEnglish,
        truncated: agendaReceipt.data.truncated?.tasks === true,
        type: "task",
      });
      const events = formatRows(eventRows, {
        isEnglish,
        truncated: agendaReceipt.data.truncated?.events === true,
        type: "event",
      });
      return isEnglish
        ? `Today’s tasks: ${tasks}. Today’s events: ${events}.`
        : `งานวันนี้: ${tasks} | นัดหมายวันนี้: ${events}`;
    }
    return null;
  }

  const taskRows =
    taskReceipt?.status === "succeeded" && taskReceipt.effect === "read"
      ? safeReceiptRows(taskReceipt.data?.tasks, "task")
      : null;
  const eventRows =
    eventReceipt?.status === "succeeded" && eventReceipt.effect === "read"
      ? safeReceiptRows(eventReceipt.data?.events, "event")
      : null;

  if (taskRows && eventRows) {
    const taskTruncated =
      taskReceipt.data.truncated?.tasks === true ||
      (taskReceipt.executorKey === "tasks.today.read" &&
        taskReceipt.data.truncated === true);
    const eventTruncated =
      eventReceipt.data.truncated?.events === true ||
      (eventReceipt.executorKey === "events.today.read" &&
        eventReceipt.data.truncated === true);
    const tasks = formatRows(taskRows, {
      isEnglish,
      truncated: taskTruncated,
      type: "task",
    });
    const events = formatRows(eventRows, {
      isEnglish,
      truncated: eventTruncated,
      type: "event",
    });
    return isEnglish
      ? `Today’s tasks: ${tasks}. Today’s events: ${events}.`
      : `งานวันนี้: ${tasks} | นัดหมายวันนี้: ${events}`;
  }

  if (eventRows && !taskRows) {
    const events = formatRows(eventRows, {
      isEnglish,
      truncated: eventReceipt.data.truncated === true,
      type: "event",
    });
    return isEnglish
      ? `Today’s events: ${events}.`
      : `นัดหมายวันนี้: ${events}`;
  }

  const conditionalPlan = routed?.conditionalPlan;
  if (taskRows && !eventRows && !conditionalPlan) {
    const tasks = formatRows(taskRows, {
      isEnglish,
      truncated: taskReceipt.data.truncated === true,
      type: "task",
    });
    return isEnglish ? `Today’s tasks: ${tasks}.` : `งานวันนี้: ${tasks}`;
  }
  if (!conditionalPlan || !taskRows || eventRows || receipts.length !== 1) {
    return null;
  }

  const taskReceiptOnly = receipts[0];
  if (
    taskReceiptOnly.executorKey !== conditionalPlan.firstExecutorKey ||
    taskReceiptOnly.status !== "succeeded" ||
    taskReceiptOnly.effect !== "read" ||
    !Array.isArray(taskReceiptOnly.data?.tasks)
  ) {
    return null;
  }

  const expectedTitle = normalizedTaskTitle(conditionalPlan.taskTitle);
  const taskFound = expectedTitle
    ? taskReceiptOnly.data.tasks.some(
        (task) => normalizedTaskTitle(task?.title) === expectedTitle,
      )
    : taskReceiptOnly.data.tasks.length > 0;
  if (taskFound) return null;

  const title = safeDisplayLabel(conditionalPlan.taskTitle);
  if (isEnglish) {
    return title
      ? `I didn’t find a task named “${title}” today, so I did not check today’s events.`
      : "I didn’t find any tasks today, so I did not check today’s events.";
  }
  return title
    ? `วันนี้ไม่พบงานชื่อ “${title}” จึงไม่ได้ค้นหานัดหมายตามเงื่อนไข`
    : "วันนี้ไม่พบงาน จึงไม่ได้ค้นหานัดหมายตามเงื่อนไข";
}
