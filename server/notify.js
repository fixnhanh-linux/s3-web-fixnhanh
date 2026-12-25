import { db } from './db.js';

/** Thông báo trong web. Cùng `link` mà chưa đọc thì gộp lại, tránh dồn hàng trăm dòng. */
export function notify(userId, title, body, link = '') {
  const old = link && db.get('SELECT id,n FROM notifications WHERE user_id=? AND link=? AND title=? AND read=0', userId, link, title);
  if (old) db.run('UPDATE notifications SET n=n+1, body=?, created_at=? WHERE id=?', body, Date.now(), old.id);
  else db.run('INSERT INTO notifications(user_id,title,body,link,created_at) VALUES(?,?,?,?,?)', userId, title, body, link, Date.now());
}
