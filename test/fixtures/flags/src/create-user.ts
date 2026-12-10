// The options type from the README's "Get Started" example.
type UserOptions = {
    /**
     * User's age
     */
    age?: number;
    /**
     * Grant admin privileges
     */
    admin?: boolean;
};

/**
 * Create a new user in the database
 * @param name The username to create
 */
export default function main(name: string, options: UserOptions) {
    console.log(JSON.stringify({ name, ...options }));
}
