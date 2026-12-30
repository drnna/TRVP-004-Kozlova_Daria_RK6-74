USE trvp004;
SELECT s.id, s.film, s.start, s.minutes, h.name, h.capacity,
       COALESCE(SUM(b.qty),0) AS reserved,
       h.capacity - COALESCE(SUM(b.qty),0) AS free
FROM shows s JOIN halls h ON h.id=s.hall
LEFT JOIN bookings b ON b.show_id=s.id
GROUP BY s.id ORDER BY s.start;

SELECT b.id, b.person, b.qty, s.film, s.start, b.show_id
FROM bookings b JOIN shows s ON s.id=b.show_id
ORDER BY b.seq;
