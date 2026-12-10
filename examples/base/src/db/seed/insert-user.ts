/**
 * Inserts a user into the database.
 * @param args Some arguments
 */
export default function insertUser([email, password]: [string, string]) {
    console.log("Seeding user...");
    console.log("  Email:", email);
    console.log("  Password:", password);
}
