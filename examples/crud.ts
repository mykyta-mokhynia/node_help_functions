import type { Pool } from 'mysql2/promise';
import { createDatabase, deleteFrom, insert, select, update, upsert } from '@mykyta-mokhynia/mysql2-helpers';

interface Course {
  id: number;
  courseName: string;
}

export function courses(pool: Pool) {
  const db = createDatabase(pool, { camelCase: true });
  const byId = (id: number) => ({ conditions: [{ column: 'id', value: id }] });

  return {
    find: (id: number) => db.first<Course>(select('courses', ['id', 'course_name'], byId(id))),
    rename: (id: number, name: string) => db.write(update('courses', { course_name: name }, byId(id))),
    save: (id: number, name: string) =>
      db.write(upsert('courses', { id, course_name: name }, ['course_name'])),
    remove: (id: number) => db.write(deleteFrom('courses', byId(id))),
    createWithLesson: (name: string, title: string) => db.transaction(async tx => {
      const course = await tx.write(insert('courses', { course_name: name }));
      await tx.write(insert('lessons', { course_id: course.insertId, title }));
      return course.insertId;
    })
  };
}
