import { QueryInfo, SQLColumn, generateUpsertQuery } from "/mysql-query-utils";
import { Type } from "models/tables/Type"; //Example

export function getCourseUpsertQuery(type: Type): QueryInfo {
    const columns: SQLColumn[] = [
        { name: "id", value: course.id },
        { name: "type_name", value: course.typeName },
        { name: "type_value", value: course.typeValue },
    ];

    // Only include id if it's not 0 (auto-increment)
    if (course.id && course.id !== 0) {
        columns.unshift({ name: "id", value: course.id });
    }

    const tableName = "types";
    const query = generateUpsertQuery(tableName, columns, type);
    return { tableName, query };
}
