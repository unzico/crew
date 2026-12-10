interface ArrowOptions {
    /** Repeat the output */
    times?: number;
}

/** An arrow function command */
export default (word: string, options: ArrowOptions) => {
    console.log(word.repeat(options.times ?? 1));
};
