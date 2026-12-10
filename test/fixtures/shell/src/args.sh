# Prints the number of arguments and each argument.
echo "$#"
for arg in "$@"; do
    echo "[$arg]"
done
